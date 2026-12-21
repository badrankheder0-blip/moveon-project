import { db, schema } from "@mon/db";
import { and, eq, ne } from "drizzle-orm";

import { logger } from "../../lib/logger.js";
import { ownerApprovalRequired, requestApproval, type Requester } from "../approvals/approvals.service.js";
import { billedOrder, invoiceRecipient, issueInvoice } from "./invoices.service.js";

const { invoices } = schema;

type DraftableOrder = Pick<
  typeof schema.orders.$inferSelect,
  "id" | "status" | "reference" | "totalGross" | "netAmount" | "vatRate" | "priceBreakdown" | "cancellationFee" | "contactName" | "contactEmail" | "billing"
>;

/**
 * Once an order is completed, or cancelled with a fee, its invoice is drafted
 * straight away: the office checks it and sends it, instead of having to
 * remember to create it. Nothing is sent to the customer from here.
 *
 * `by` is the staff member who made the change, or null when the customer
 * cancelled. A member whose invoices wait for the owner gets the usual
 * approval request instead of a draft, so the owner's control still holds.
 * Never throws: the status change has happened either way.
 */
export async function draftInvoiceAfter(order: DraftableOrder, by: Requester | null): Promise<void> {
  try {
    const billed = billedOrder(order);
    const amount = Number(billed.totalGross) || 0;
    if (!(order.status === "completed" || order.status === "cancelled") || amount <= 0) return;

    const [live] = await db
      .select({ id: invoices.id })
      .from(invoices)
      .where(and(eq(invoices.orderId, order.id), ne(invoices.status, "cancelled")))
      .limit(1);
    if (live) return;

    if (by && (await ownerApprovalRequired(by.id))) {
      // The approval checks the order total itself (it still matches on approval); the summary shows what is billed.
      const recipient = invoiceRecipient(order);
      await requestApproval(by, "invoice.create", { orderId: order.id, amount: order.totalGross }, {
        action: "create",
        orderId: order.id,
        orderReference: order.reference,
        customer: recipient.name,
        customerEmail: recipient.email,
        amount: billed.totalGross,
      });
      return;
    }

    await issueInvoice(order.id, null, {
      actor: { name: "Automatisch", isSystem: true },
      ...(by ? { ipAddress: by.ipAddress, requestId: by.requestId } : {}),
    });
  } catch (error) {
    logger.warn({ err: error, orderId: order.id }, "Could not draft the invoice after a status change");
  }
}
