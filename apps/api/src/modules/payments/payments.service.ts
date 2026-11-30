import { formatMoney, parseMoney } from "@mon/core";
import { db, schema } from "@mon/db";
import { eq } from "drizzle-orm";

import { AppError } from "../../lib/errors.js";
import { recordAudit } from "../audit/audit.service.js";
import type { ActorContext } from "../invoices/invoices.service.js";

const { payments, orders } = schema;

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

/** A payment as the office enters it by hand. */
export interface PaymentInput {
  amount: string;
  kind: "deposit" | "balance" | "refund";
  method?: "bank_transfer" | "cash" | "card" | undefined;
  reference?: string | undefined;
  note?: string | undefined;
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
export async function recordPayment(tx: Tx, orderId: string, body: PaymentInput, userId: string, context: ActorContext) {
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
