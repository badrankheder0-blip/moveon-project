import { db, schema } from "@mon/db";
import { eq } from "drizzle-orm";
import type { Request } from "express";
import { z } from "zod";

import { AppError } from "../../lib/errors.js";
import { requestCan } from "../../middleware/require-permission.js";

export const documentParams = z.object({
  document: z.enum(["invoice", "order", "quote"]),
  id: z.string().uuid(),
});

type DocumentParams = z.infer<typeof documentParams>;

export async function resolveExportDocument(req: Request, params: DocumentParams) {
  const { document, id } = params;
  const { invoices, orders, salesQuotes } = schema;
  const permission = document === "invoice" ? "payments.read" : document === "order" ? "orders.read" : "quotes.read";
  if (!(await requestCan(req, permission))) throw AppError.insufficientRole(permission);

  const [row] = document === "invoice"
    ? await db.select({ reference: invoices.number, updatedAt: invoices.updatedAt }).from(invoices).where(eq(invoices.id, id))
    : document === "order"
      ? await db.select({ reference: orders.reference, updatedAt: orders.updatedAt }).from(orders).where(eq(orders.id, id))
      : await db.select({ reference: salesQuotes.number, updatedAt: salesQuotes.updatedAt }).from(salesQuotes).where(eq(salesQuotes.id, id));
  if (!row) throw AppError.notFound("Document");

  return {
    payload: { document, id, version: row.updatedAt.toISOString() },
    page: document === "invoice" ? "invoices" : document === "order" ? "orders" : "quotes",
    entityType: document === "quote" ? "sales_quote" : document,
    reference: row.reference,
  };
}
