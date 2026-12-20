import { formatMoney, parseMoney } from "@mon/core";
import { db, schema } from "@mon/db";
import { and, eq, ne } from "drizzle-orm";

import { AppError } from "../../lib/errors.js";
import { recordAudit } from "../audit/audit.service.js";
import type { ActorContext } from "../invoices/invoices.service.js";

const { payments, orders, invoices } = schema;

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

/** A payment as the office enters it by hand. */
export interface PaymentInput {
  amount: string;
  kind: "deposit" | "balance" | "refund";
  method?: "bank_transfer" | "cash" | "card" | "online" | undefined;
  reference?: string | undefined;
  note?: string | undefined;
}

/**
 * Keeps the order's live invoice in step with what has been paid.
 *
 * Marking an invoice paid books the payment on the order (invoices.service,
 * bookInvoicePayment); this is the other direction. Without it, money recorded
 * on the order left its invoice "sent": the customer's account showed it
 * unpaid and the overdue reminder could go to someone who had paid. Paid in
 * full marks a sent invoice paid; a refund that leaves it short opens it again.
 * Also run when an invoice is sent, for an order paid before it was issued
 * (cash on the day, then the invoice), so it does not go out as owing.
 */
export async function settleInvoice(tx: Tx, orderId: string, context: ActorContext): Promise<void> {
  const [order] = await tx
    .select({ id: orders.id, totalGross: orders.totalGross, paidAmount: orders.paidAmount })
    .from(orders)
    .where(eq(orders.id, orderId))
    .limit(1);
  if (!order) return;
  const paid = parseMoney(order.paidAmount);

  const [invoice] = await tx
    .select()
    .from(invoices)
    .where(and(eq(invoices.orderId, order.id), ne(invoices.status, "cancelled")))
    .for("update")
    .limit(1);
  if (!invoice) return;

  // An invoice may differ from the order; it is settled when what it asks for is paid.
  const due = Math.min(parseMoney(invoice.totalGross), parseMoney(order.totalGross));
  const settled = paid >= due;
  const now = new Date();

  let patch: Partial<typeof invoices.$inferInsert> | null = null;
  let action = "";
  // A draft stays a draft until the office sends it (sending settles it then):
  // otherwise a pre-paid job's invoice turned "paid" and never went out.
  if (settled && invoice.status === "sent") {
    patch = { status: "paid", paidAt: now };
    action = "invoice.paid";
  } else if (!settled && invoice.status === "paid") {
    patch = { status: invoice.sentAt ? "sent" : "draft", paidAt: null };
    action = "invoice.payment_undone";
  }
  if (!patch) return;

  await tx.update(invoices).set({ ...patch, updatedAt: now }).where(eq(invoices.id, invoice.id));
  await recordAudit(
    {
      actor: context.actor,
      action,
      entityType: "invoice",
      entityId: invoice.id,
      entityLabel: invoice.number,
      changes: {
        number: invoice.number,
        status: { from: invoice.status, to: patch.status },
        totalGross: invoice.totalGross,
        paidAmount: formatMoney(paid),
        via: "payment",
      },
      ipAddress: context.ipAddress,
      requestId: context.requestId,
    },
    tx,
  );
}

/**
 * Records a payment inside the caller's transaction.
 *
 * The ledger is append-only and `orders.paid_amount` is derived from it in the
 * same transaction, so the summary can never drift from its own history —
 * unlike the legacy design, where `bezahlt_betrag` was a single mutable number
 * updated from the browser with no record of how it got there.
 *
 * Returns the order as it now is, so a receipt can be mailed after commit.
 */
export async function recordPayment(tx: Tx, orderId: string, body: PaymentInput, userId: string | null, context: ActorContext) {
  const [order] = await tx.select().from(orders).where(eq(orders.id, orderId)).for("update").limit(1);

  if (!order) {
    throw AppError.notFound("Order");
  }

  // A refund reduces the balance; everything else increases it.
  const signedAmount = body.kind === "refund" ? -parseMoney(body.amount) : parseMoney(body.amount);

  const nextPaid = parseMoney(order.paidAmount) + signedAmount;

  if (nextPaid < 0) {
    throw AppError.unprocessable("A refund cannot exceed the amount already paid.");
  }

  // A cancelled order still takes money that really arrived (a transfer or a card
  // payment landing after the cancellation): what is above the fee then shows as a refund due.
  if (nextPaid > parseMoney(order.totalGross)) {
    throw AppError.unprocessable("Payments would exceed the order total.");
  }

  const [entry] = await tx
    .insert(payments)
    .values({
      orderId,
      amount: formatMoney(signedAmount),
      kind: body.kind,
      method: body.method ?? null,
      reference: body.reference ?? null,
      note: body.note ?? null,
      recordedBy: userId,
    })
    .returning();

  await tx.update(orders).set({ paidAmount: formatMoney(nextPaid), updatedAt: new Date() }).where(eq(orders.id, orderId));
  await settleInvoice(tx, orderId, context);

  await recordAudit(
    {
      actor: context.actor,
      action: "payment.recorded",
      entityType: "order",
      entityId: orderId,
      entityLabel: order.reference,
      changes: {
        kind: body.kind,
        method: body.method ?? null,
        amount: body.amount,
        paidAmount: { from: order.paidAmount, to: formatMoney(nextPaid) },
        ...(context.approvalId ? { approvalId: context.approvalId, approvedBy: context.approvedBy ?? null } : {}),
      },
      ipAddress: context.ipAddress,
      requestId: context.requestId,
    },
    tx,
  );

  // `paidAmount` is overridden with the new total, because `order` was read
  // before the update and still holds the old one — a receipt quoting the
  // previous balance is worse than no receipt.
  return { entry: entry!, paidAmount: formatMoney(nextPaid), order: { ...order, paidAmount: formatMoney(nextPaid) } };
}
