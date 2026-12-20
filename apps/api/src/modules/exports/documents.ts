import { db, schema } from "@mon/db";
import { eq, sql } from "drizzle-orm";
import type { Request } from "express";
import { z } from "zod";

import { AppError } from "../../lib/errors.js";
import { requestCan } from "../../middleware/require-permission.js";

export const documentParams = z.object({
  document: z.enum(["invoice", "order", "quote", "claim"]),
  id: z.string().uuid(),
});

type DocumentParams = z.infer<typeof documentParams>;

export async function resolveExportDocument(req: Request, params: DocumentParams) {
  const { document, id } = params;
  const { damageClaims, invoices, orders, salesQuotes } = schema;
  const permission = document === "invoice" ? "payments.read" : document === "order" ? "orders.read" : document === "claim" ? "complaints.read" : "quotes.read";
  if (!(await requestCan(req, permission))) throw AppError.insufficientRole(permission);

  const [row] = document === "invoice"
    ? await db.select({ reference: invoices.number, updatedAt: invoices.updatedAt }).from(invoices).where(eq(invoices.id, id))
    : document === "order"
      ? await db.select({ reference: orders.reference, updatedAt: orders.updatedAt }).from(orders).where(eq(orders.id, id))
      : document === "claim"
        ? await db.select({ reference: sql<string>`coalesce(${damageClaims.caseNumber}, ${damageClaims.item})`, updatedAt: damageClaims.updatedAt }).from(damageClaims).where(eq(damageClaims.id, id))
        : await db.select({ reference: salesQuotes.number, updatedAt: salesQuotes.updatedAt }).from(salesQuotes).where(eq(salesQuotes.id, id));
  if (!row) throw AppError.notFound("Document");

  return {
    payload: { document, id, version: row.updatedAt.toISOString() },
    page: document === "invoice" ? "invoices" : document === "order" ? "orders" : document === "claim" ? "claims" : "quotes",
    entityType: document === "quote" ? "sales_quote" : document === "claim" ? "damage_claim" : document,
    reference: row.reference,
  };
}

/**
 * The document itself, as the PDF the customer gets (one letterhead for all:
 * lib/pdf-kit.ts). The dashboard's "PDF" and "Drucken" buttons open this.
 * Damage reports have their own route (claims), so they answer null here.
 */
export async function exportDocumentPdf(params: DocumentParams): Promise<{ filename: string; data: Buffer } | null> {
  const { document, id } = params;
  if (document === "invoice") {
    const { invoices, orders } = schema;
    const [found] = await db
      .select({ invoice: invoices, reference: orders.reference, orderPaid: orders.paidAmount })
      .from(invoices)
      .innerJoin(orders, eq(orders.id, invoices.orderId))
      .where(eq(invoices.id, id))
      .limit(1);
    if (!found) throw AppError.notFound("Invoice");
    const { renderInvoicePdf } = await import("../invoices/invoice-documents.js");
    const { outstandingOn } = await import("../invoices/invoices.service.js");
    return {
      filename: `Rechnung_${found.invoice.number}.pdf`,
      data: await renderInvoicePdf({
        invoice: found.invoice,
        orderReference: found.reference,
        outstanding: outstandingOn(found.invoice, found.orderPaid),
      }),
    };
  }
  if (document === "order") {
    const { getOrderById } = await import("../orders/orders.service.js");
    const { renderQuote } = await import("../orders/order-quote.js");
    return renderQuote(await getOrderById(id), new Date());
  }
  if (document === "quote") {
    const { salesQuotePdfById } = await import("../sales-quotes/sales-quotes.routes.js");
    return salesQuotePdfById(id);
  }
  return null;
}
