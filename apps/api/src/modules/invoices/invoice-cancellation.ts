import { db, schema } from "@mon/db";
import { eq } from "drizzle-orm";

import { logger } from "../../lib/logger.js";
import { renderInvoicePdf } from "./invoice-documents.js";
import { sendInvoiceMail } from "./invoice-mail.js";
import { cancellationAsInvoice, type InvoiceRow } from "./invoices.service.js";

const { invoiceCancellations, invoices, orders } = schema;

/** An invoice's cancellation invoice, shaped as an invoice, with the order's reference. */
export async function loadCancellation(invoiceId: string): Promise<{ document: InvoiceRow; orderReference: string | null; orderLocale: string } | null> {
  const [found] = await db
    .select({ cancellation: invoiceCancellations, original: { number: invoices.number, details: invoices.details }, reference: orders.reference, locale: orders.locale })
    .from(invoiceCancellations)
    .innerJoin(invoices, eq(invoices.id, invoiceCancellations.invoiceId))
    .innerJoin(orders, eq(orders.id, invoiceCancellations.orderId))
    .where(eq(invoiceCancellations.invoiceId, invoiceId))
    .limit(1);
  if (!found) return null;
  return { document: cancellationAsInvoice(found.cancellation, found.original), orderReference: found.reference, orderLocale: found.locale ?? "de" };
}

export function cancellationPdf(document: InvoiceRow, orderReference: string | null): Promise<Buffer> {
  return renderInvoicePdf({ invoice: document, orderReference, outstanding: "0.00" });
}

/**
 * Emails the cancellation invoice to the customer, as the PDF, and notes when
 * it left. Run after the commit that issued it; a mail failure is logged and
 * the document stays downloadable from the dashboard.
 */
export async function sendCancellationInvoice(invoiceId: string): Promise<void> {
  const loaded = await loadCancellation(invoiceId);
  if (!loaded || !loaded.document.customer.email) return;
  try {
    const pdf = await cancellationPdf(loaded.document, loaded.orderReference);
    await sendInvoiceMail("cancellation", loaded.document, loaded.orderLocale, [
      { filename: `Stornorechnung_${loaded.document.number}.pdf`, content: pdf, contentType: "application/pdf" },
    ]);
    await db.update(invoiceCancellations).set({ sentAt: new Date() }).where(eq(invoiceCancellations.invoiceId, invoiceId));
  } catch (error) {
    logger.error({ err: error, invoiceId }, "Cancellation invoice email failed");
  }
}
