import { formatMoney, parseMoney } from "@mon/core";
import { db, schema } from "@mon/db";
import { asc, eq, sql } from "drizzle-orm";
import { Router } from "express";
import { z } from "zod";

import { AppError } from "../../lib/errors.js";
import { asyncHandler } from "../../middleware/error-handler.js";
import { requireAuth } from "../../middleware/require-auth.js";
import { hasPermission, requirePermission } from "../../middleware/require-permission.js";
import { validate, validatedParams } from "../../middleware/validate.js";
import { requesterOf } from "../approvals/approvals.routes.js";
import { ownerApprovalRequired, presentApproval, requestApproval } from "../approvals/approvals.service.js";
import { sendPaymentReceiptMail } from "../orders/order-mail.js";
import { bundleOrders, getBundle } from "../orders/order-bundles.js";
import { recordPayment } from "./payments.service.js";

const { payments, orders } = schema;

export const paymentsRouter: Router = Router();

paymentsRouter.use(requireAuth);

const orderParam = z.object({ orderId: z.string().uuid() });

/** The payment ledger for one order. Customers may read their own. */
paymentsRouter.get(
  "/:orderId",
  validate({ params: orderParam }),
  asyncHandler(async (req, res) => {
    const orderId = validatedParams<{ orderId: string }>(req).orderId;

    const [order] = await db
      .select({ id: orders.id, userId: orders.userId, status: orders.status, totalGross: orders.totalGross, paidAmount: orders.paidAmount, cancellationFee: orders.cancellationFee })
      .from(orders)
      .where(eq(orders.id, orderId))
      .limit(1);

    // Ownership is what opens this route to a customer; the capability only
    // widens it to staff. Checking ownership first also keeps the customer's
    // own request down to a single query.
    const isOwner = order?.userId === req.user!.id;

    if (!order || (!isOwner && !(await hasPermission(req.user!.id, "payments.read")))) {
      throw AppError.notFound("Order");
    }

    const ledger = await db
      .select()
      .from(payments)
      .where(eq(payments.orderId, orderId))
      .orderBy(asc(payments.recordedAt));

    // A cancelled order owes its fee only; a negative amount is money to refund.
    const owed = order.status === "cancelled" ? parseMoney(order.cancellationFee ?? "0") : parseMoney(order.totalGross);
    const outstanding = owed - parseMoney(order.paidAmount);

    res.json({
      orderId,
      totalGross: order.totalGross,
      paidAmount: order.paidAmount,
      outstanding: formatMoney(Math.max(outstanding, 0)),
      refundDue: formatMoney(Math.max(-outstanding, 0)),
      cancelled: order.status === "cancelled",
      ledger,
    });
  }),
);

const recordBody = z.object({
  amount: z
    .string()
    .regex(/^\d+(\.\d{1,2})?$/, "Expected a decimal amount.")
    // A payment of nothing is no payment: it would only mail a receipt for 0,00 €.
    .refine((value) => Number.parseFloat(value) > 0, "The amount must be above 0."),
  kind: z.enum(["deposit", "balance", "refund"]),
  method: z.enum(["bank_transfer", "cash", "card"]).optional(),
  reference: z.string().trim().max(120).optional(),
  note: z.string().trim().max(500).optional(),
});

/**
 * Records a payment entered by hand — the cash a customer handed the team on
 * site, a transfer seen on the bank statement.
 *
 * For an account whose invoice work waits for the owner, nothing is recorded:
 * the request is filed (202) and the owner approves or rejects it. Payments a
 * payment provider reports on its own never come through this route.
 */
paymentsRouter.post(
  "/:orderId",
  requirePermission("payments.write"),
  validate({ params: orderParam, body: recordBody }),
  asyncHandler(async (req, res) => {
    const orderId = validatedParams<{ orderId: string }>(req).orderId;
    const body = req.body as z.infer<typeof recordBody>;

    if (await ownerApprovalRequired(req.user!.id)) {
      const [order] = await db
        .select({ id: orders.id, reference: orders.reference, contactName: orders.contactName, totalGross: orders.totalGross })
        .from(orders)
        .where(eq(orders.id, orderId))
        .limit(1);
      if (!order) throw AppError.notFound("Order");

      const payment = Object.fromEntries(Object.entries(body).filter(([, value]) => value !== undefined));
      const approval = await requestApproval(requesterOf(req), "payment.record", { orderId, payment }, {
        action: "payment",
        orderId,
        orderReference: order.reference,
        customer: order.contactName,
        amount: body.amount,
        kind: body.kind,
        method: body.method ?? null,
        orderTotal: order.totalGross,
      });
      res.status(202).json({ approval: presentApproval(approval) });
      return;
    }

    const result = await db.transaction((tx) =>
      recordPayment(tx, orderId, body, req.user!.id, {
        actor: { id: req.user!.id, email: req.user!.email },
        ipAddress: req.ip,
        requestId: req.requestId,
      }),
    );

    // After the commit, and deliberately not inside it: an email cannot be
    // un-sent, so it must not go out for a payment the database rolled back.
    await sendPaymentReceiptMail(result.order, {
      amount: body.amount,
      kind: body.kind,
      method: body.method ?? null,
    });

    // `order` is internal plumbing for the receipt, not part of the response
    // contract — the endpoint answered with the entry and the new total before
    // this change and still does.
    res.status(201).json({ entry: result.entry, paidAmount: result.paidAmount });
  }),
);

const bundleParam = z.object({ bundleId: z.string().uuid() });
const bundleBody = recordBody.omit({ kind: true });

/**
 * One transfer for a booking of several services (the deposit the overview
 * asked for, under the booking's reference), split across its services:
 * each one's open deposit first, in the order of their dates, then any rest
 * towards their open balances. One receipt goes to the customer.
 */
paymentsRouter.post(
  "/bundles/:bundleId",
  requirePermission("payments.write"),
  validate({ params: bundleParam, body: bundleBody }),
  asyncHandler(async (req, res) => {
    const bundleId = validatedParams<{ bundleId: string }>(req).bundleId;
    const body = req.body as z.infer<typeof bundleBody>;
    const bundle = await getBundle(bundleId);
    if (!bundle) throw AppError.notFound("Booking");

    const list = (await bundleOrders(bundleId)).filter((order) => order.status === "confirmed" || order.status === "completed");
    let rest = Math.round(parseMoney(body.amount) * 100);
    if (rest <= 0) throw AppError.unprocessable("Enter an amount above zero.");
    const shares: { orderId: string; reference: string; kind: "deposit" | "balance"; cents: number }[] = [];
    const open = new Map(list.map((order) => [order.id, Math.round((parseMoney(order.totalGross) - parseMoney(order.paidAmount)) * 100)]));
    for (const order of list) {
      const depositOpen = Math.max(Math.round((parseMoney(order.depositAmount) - parseMoney(order.paidAmount)) * 100), 0);
      const share = Math.min(rest, depositOpen, open.get(order.id) ?? 0);
      if (share > 0) {
        shares.push({ orderId: order.id, reference: order.reference, kind: "deposit", cents: share });
        open.set(order.id, (open.get(order.id) ?? 0) - share);
        rest -= share;
      }
    }
    for (const order of list) {
      const share = Math.min(rest, open.get(order.id) ?? 0);
      if (share > 0) {
        shares.push({ orderId: order.id, reference: order.reference, kind: "balance", cents: share });
        open.set(order.id, (open.get(order.id) ?? 0) - share);
        rest -= share;
      }
    }
    if (rest > 0) throw AppError.unprocessable("The amount is more than the booking still owes.");
    if (!shares.length) throw AppError.unprocessable("Nothing is open on this booking.");

    const reference = body.reference ?? bundle.reference;
    const note = [`Sammelzahlung ${bundle.reference}`, body.note].filter(Boolean).join(" · ");
    const paymentOf = (share: (typeof shares)[number]) => ({
      amount: formatMoney(share.cents / 100),
      kind: share.kind,
      ...(body.method ? { method: body.method } : {}),
      reference,
      note,
    });

    if (await ownerApprovalRequired(req.user!.id)) {
      const byId = new Map(list.map((order) => [order.id, order]));
      const approvals = [];
      for (const share of shares) {
        const order = byId.get(share.orderId)!;
        const payment = paymentOf(share);
        approvals.push(presentApproval(await requestApproval(requesterOf(req), "payment.record", { orderId: share.orderId, payment }, {
          action: "payment",
          orderId: share.orderId,
          orderReference: order.reference,
          customer: order.contactName,
          amount: payment.amount,
          kind: payment.kind,
          method: body.method ?? null,
          orderTotal: order.totalGross,
        })));
      }
      res.status(202).json({ approvals });
      return;
    }

    const context = { actor: { id: req.user!.id, email: req.user!.email }, ipAddress: req.ip, requestId: req.requestId };
    const results = await db.transaction(async (tx) => {
      const done = [];
      for (const share of shares) done.push(await recordPayment(tx, share.orderId, paymentOf(share), req.user!.id, context));
      return done;
    });

    // One receipt for the one transfer, under the booking's reference.
    const after = await bundleOrders(bundleId);
    const counted = after.filter((order) => order.status !== "cancelled" && order.status !== "quoted");
    const first = results[0]!.order;
    await sendPaymentReceiptMail(
      {
        ...first,
        reference: bundle.reference,
        paidAmount: formatMoney(counted.reduce((sum, order) => sum + parseMoney(order.paidAmount), 0)),
        totalGross: formatMoney(counted.reduce((sum, order) => sum + parseMoney(order.totalGross), 0)),
      },
      { amount: body.amount, kind: shares.every((share) => share.kind === "deposit") ? "deposit" : "balance", method: body.method ?? null },
    );

    res.status(201).json({ shares: shares.map((share) => ({ orderId: share.orderId, reference: share.reference, kind: share.kind, amount: formatMoney(share.cents / 100) })) });
  }),
);

/** Monthly revenue, for the billing view. */
paymentsRouter.get(
  "/reports/monthly",
  requirePermission("payments.read"),
  validate({
    query: z.object({
      year: z.coerce.number().int().min(2024).max(2100),
      month: z.coerce.number().int().min(1).max(12),
    }),
  }),
  asyncHandler(async (req, res) => {
    const { year, month } = req.query as unknown as { year: number; month: number };

    // Aggregated in Postgres in the business time zone. The legacy report
    // built month boundaries with toISOString(), which shifted them and moved
    // edge-of-month orders into the neighbouring month.
    const [row] = await db
      .select({
        total: sql<string>`coalesce(sum(${payments.amount}), 0)::text`,
        count: sql<number>`count(*)::int`,
      })
      .from(payments)
      .where(
        sql`date_trunc('month', ${payments.recordedAt} AT TIME ZONE 'Europe/Berlin')
            = make_date(${year}, ${month}, 1)`,
      );

    res.json({ year, month, total: row?.total ?? "0", payments: row?.count ?? 0 });
  }),
);
