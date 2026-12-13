import { createHash, randomBytes } from "node:crypto";

import { hashPassword } from "@mon/auth";
import { db, schema } from "@mon/db";
import { and, eq, inArray, isNull, notInArray, or, sql, type AnyColumn } from "drizzle-orm";

import { AppError } from "../../lib/errors.js";
import { recordAudit, type AuditActor } from "../audit/audit.service.js";

const {
  users, orders, salesQuotes, salesQuoteFiles, orderFiles, orderNotes, invoices, payments, leads, reviews,
  chatThreads, chatMessages, complaints, complaintMessages, refreshTokens, verificationTokens,
} = schema;

/**
 * A customer's rights under the GDPR, carried out from the dashboard:
 * access (Art. 15) and portability (Art. 20) as one JSON file, and erasure
 * (Art. 17) as anonymisation.
 *
 * Erasure keeps what the law requires the business to keep: invoices,
 * cancellation invoices and payments stay as issued (§ 147 AO, § 14b UStG —
 * Art. 17 (3) (b)), and the handover signature stays as evidence for possible
 * claims (Art. 17 (3) (e)). Everything else that names, reaches or locates
 * the person is removed or overwritten, and the account can no longer sign in.
 * It is refused while a booking is still open or an invoice unpaid: the
 * contract is not finished, and the data is still needed to finish it.
 */

const lower = (column: AnyColumn) => sql`lower(${column})`;

async function customerScope(emailInput: string) {
  const email = emailInput.trim().toLowerCase();
  const accounts = await db.select().from(users).where(and(eq(users.email, email), eq(users.role, "customer")));
  const userIds = accounts.map((account) => account.id);
  const byOrder = or(sql`${lower(orders.contactEmail)} = ${email}`, userIds.length ? inArray(orders.userId, userIds) : undefined)!;
  const byQuote = or(sql`${lower(salesQuotes.customerEmail)} = ${email}`, userIds.length ? inArray(salesQuotes.customerUserId, userIds) : undefined)!;
  return { email, accounts, userIds, byOrder, byQuote };
}

/** Everything held about the customer with this email, as one document. */
export async function exportCustomerData(emailInput: string, actor: AuditActor) {
  const scope = await customerScope(emailInput);
  const orderRows = await db.select().from(orders).where(scope.byOrder);
  const orderIds = orderRows.map((row) => row.id);
  const quoteRows = await db.select().from(salesQuotes).where(scope.byQuote);
  const quoteIds = quoteRows.map((row) => row.id);

  if (!scope.accounts.length && !orderRows.length && !quoteRows.length) {
    const leadCount = await db.select({ id: leads.id }).from(leads).where(sql`${lower(leads.email)} = ${scope.email}`);
    if (!leadCount.length) throw AppError.notFound("Customer");
  }

  const threads = scope.userIds.length ? await db.select().from(chatThreads).where(inArray(chatThreads.userId, scope.userIds)) : [];
  const complaintRows = scope.userIds.length ? await db.select().from(complaints).where(inArray(complaints.userId, scope.userIds)) : [];

  const document = {
    exportedAt: new Date().toISOString(),
    subject: scope.email,
    note: "Auskunft nach Art. 15 und Datenübertragung nach Art. 20 DSGVO. Dateien sind mit Namen und Datum aufgeführt; die Dateien selbst stellen wir auf Anfrage bereit.",
    accounts: scope.accounts.map(({ passwordHash: _secret, ...account }) => account),
    orders: orderRows,
    quotesAndRequests: quoteRows,
    invoices: orderIds.length ? await db.select().from(invoices).where(inArray(invoices.orderId, orderIds)) : [],
    cancellationInvoices: orderIds.length ? await db.select().from(schema.invoiceCancellations).where(inArray(schema.invoiceCancellations.orderId, orderIds)) : [],
    payments: orderIds.length ? await db.select().from(payments).where(inArray(payments.orderId, orderIds)) : [],
    files: [
      ...(orderIds.length ? await db.select({ order: orderFiles.orderId, name: orderFiles.name, type: orderFiles.contentType, uploadedBy: orderFiles.uploaderName, at: orderFiles.createdAt }).from(orderFiles).where(inArray(orderFiles.orderId, orderIds)) : []),
      ...(quoteIds.length ? await db.select({ quote: salesQuoteFiles.quoteId, name: salesQuoteFiles.name, kind: salesQuoteFiles.kind, at: salesQuoteFiles.createdAt }).from(salesQuoteFiles).where(inArray(salesQuoteFiles.quoteId, quoteIds)) : []),
    ],
    websiteMessages: await db.select().from(leads).where(sql`${lower(leads.email)} = ${scope.email}`),
    reviews: scope.userIds.length ? await db.select().from(reviews).where(inArray(reviews.userId, scope.userIds)) : [],
    chats: await Promise.all(threads.map(async (thread) => ({ ...thread, messages: await db.select().from(chatMessages).where(eq(chatMessages.threadId, thread.id)) }))),
    complaints: await Promise.all(complaintRows.map(async (row) => ({ ...row, messages: await db.select().from(complaintMessages).where(eq(complaintMessages.complaintId, row.id)) }))),
  };

  await recordAudit({ actor, action: "customer.data_exported", entityType: "customer", entityLabel: fingerprint(scope.email), changes: { orders: orderRows.length, quotes: quoteRows.length } });
  return document;
}

/** A stable label for the audit trail that does not itself keep the address. */
function fingerprint(email: string) {
  return `sha256:${createHash("sha256").update(email).digest("hex").slice(0, 16)}`;
}

const GONE = "Gelöscht (DSGVO)";

export async function eraseCustomer(emailInput: string, actor: AuditActor) {
  const scope = await customerScope(emailInput);
  const orderRows = await db.select({ id: orders.id, reference: orders.reference, status: orders.status }).from(orders).where(scope.byOrder);
  const quoteRows = await db.select({ id: salesQuotes.id }).from(salesQuotes).where(scope.byQuote);
  if (!scope.accounts.length && !orderRows.length && !quoteRows.length) throw AppError.notFound("Customer");

  const open = orderRows.filter((row) => row.status !== "completed" && row.status !== "cancelled");
  const orderIds = orderRows.map((row) => row.id);
  const unpaid = orderIds.length
    ? await db
        .select({ number: invoices.number })
        .from(invoices)
        .where(and(inArray(invoices.orderId, orderIds), isNull(invoices.paidAt), notInArray(invoices.status, ["cancelled", "paid"])))
    : [];
  if (open.length || unpaid.length) {
    throw new AppError(
      "CONFLICT",
      409,
      `Erst abschließen: ${[...open.map((row) => `Auftrag ${row.reference} (${row.status})`), ...unpaid.map((row) => `Rechnung ${row.number} offen`)].join(", ")}.`,
    );
  }

  const token = randomBytes(6).toString("hex");
  const goneEmail = `geloescht-${token}@invalid.local`;
  const lockedPassword = await hashPassword(randomBytes(32).toString("base64url"));
  const quoteIds = quoteRows.map((row) => row.id);

  const counts = await db.transaction(async (tx) => {
    if (scope.userIds.length) {
      await tx
        .update(users)
        .set({
          email: sql`'geloescht-' || substr(${users.id}::text, 1, 8) || ${"-" + token + "@invalid.local"}`,
          fullName: GONE, firstName: null, lastName: null, phone: null, avatar: null,
          savedAddresses: [], profileAddress: null, companyName: null, taxNumber: null,
          passwordHash: lockedPassword, status: "blocked", updatedAt: new Date(),
        })
        .where(inArray(users.id, scope.userIds));
      await tx.update(refreshTokens).set({ revokedAt: new Date() }).where(and(inArray(refreshTokens.userId, scope.userIds), isNull(refreshTokens.revokedAt)));
      await tx.delete(verificationTokens).where(inArray(verificationTokens.userId, scope.userIds));
      await tx.delete(reviews).where(inArray(reviews.userId, scope.userIds));
      await tx.delete(chatThreads).where(inArray(chatThreads.userId, scope.userIds));
      const complaintIds = (await tx.select({ id: complaints.id }).from(complaints).where(inArray(complaints.userId, scope.userIds))).map((row) => row.id);
      if (complaintIds.length) await tx.update(complaintMessages).set({ body: GONE }).where(and(inArray(complaintMessages.complaintId, complaintIds), eq(complaintMessages.authorType, "customer")));
    }
    if (orderIds.length) {
      await tx
        .update(orders)
        .set({
          contactName: GONE, contactFirstName: null, contactLastName: null, contactEmail: goneEmail, contactPhone: "",
          originAddress: GONE, destinationAddress: sql`case when ${orders.destinationAddress} is null then null else ${GONE} end`,
          notes: null, internalNotes: null, cancellationReason: null, answers: {}, updatedAt: new Date(),
        })
        .where(inArray(orders.id, orderIds));
      // Photos the customer sent; the crew's own documents and the signature stay.
      await tx.delete(orderFiles).where(and(inArray(orderFiles.orderId, orderIds), eq(orderFiles.uploaderName, "Kunde")));
      await tx.update(orderNotes).set({ body: GONE }).where(and(inArray(orderNotes.orderId, orderIds), eq(orderNotes.authorName, "Kunde")));
    }
    if (quoteIds.length) {
      await tx
        .update(salesQuotes)
        .set({ customerName: GONE, customerFirstName: null, customerLastName: null, customerEmail: goneEmail, customerPhone: null, company: null, address: GONE, needs: GONE, visitNote: null, updatedAt: new Date() })
        .where(inArray(salesQuotes.id, quoteIds));
      await tx.delete(salesQuoteFiles).where(and(inArray(salesQuoteFiles.quoteId, quoteIds), eq(salesQuoteFiles.kind, "photo")));
    }
    const removedLeads = await tx.delete(leads).where(sql`${lower(leads.email)} = ${scope.email}`).returning({ id: leads.id });
    const kept = orderIds.length ? await tx.select({ id: invoices.id }).from(invoices).where(inArray(invoices.orderId, orderIds)) : [];
    return { accounts: scope.userIds.length, orders: orderIds.length, quotes: quoteIds.length, websiteMessages: removedLeads.length, invoicesKept: kept.length };
  });

  await recordAudit({ actor, action: "customer.erased", entityType: "customer", entityLabel: fingerprint(scope.email), changes: counts });
  return counts;
}
