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
import { approvalRequired, presentApproval, requestApproval } from "../approvals/approvals.service.js";
import { sendPaymentReceiptMail } from "../orders/order-mail.js";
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
      .select({ id: orders.id, userId: orders.userId, totalGross: orders.totalGross, paidAmount: orders.paidAmount })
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

    const outstanding = parseMoney(order.totalGross) - parseMoney(order.paidAmount);

    res.json({
      orderId,
      totalGross: order.totalGross,
      paidAmount: order.paidAmount,
      outstanding: formatMoney(outstanding),
      ledger,
    });
  }),
);

const recordBody = z.object({
  amount: z.string().regex(/^\d+(\.\d{1,2})?$/, "Expected a decimal amount."),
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

    if (await approvalRequired(req.user!.id, "invoices")) {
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
