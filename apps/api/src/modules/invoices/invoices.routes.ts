import { db, schema } from "@mon/db";
import { and, asc, desc, eq, gte, ilike, inArray, isNotNull, lt, lte, ne, notExists, or, sql, type SQL } from "drizzle-orm";
import { Router, type Request, type RequestHandler } from "express";
import multer from "multer";
import { z } from "zod";

import { AppError } from "../../lib/errors.js";
import { singleFlight } from "../../lib/single-flight.js";
import { brandedWorkbook } from "../../lib/excel-kit.js";
import { PDF_AND_EXCEL, detectOfficeFile, officeFileName } from "../../lib/office-files.js";
import { uploadRateLimit } from "../../middleware/rate-limit.js";
import { resolveExportDocument } from "../exports/documents.js";
import { companyDetails } from "../sales-quotes/sales-quotes.service.js";
import { renderInvoicePdf, renderInvoiceXlsx } from "./invoice-documents.js";
import { logger } from "../../lib/logger.js";
import { asyncHandler } from "../../middleware/error-handler.js";
import { requireAuth } from "../../middleware/require-auth.js";
import { requestCan, requireAnyPermission, requirePermission } from "../../middleware/require-permission.js";
import { validate, validatedParams, validatedQuery } from "../../middleware/validate.js";
import { datevParams, datevPayload, requesterOf } from "../approvals/approvals.routes.js";
import {
  consumeExportApproval,
  ownerApprovalRequired,
  presentApproval,
  requestApproval,
} from "../approvals/approvals.service.js";
import { importApprovalRows, parseInvoiceCsv, planInvoiceImport, runInvoiceImport, storedRows } from "./invoice-import.js";
import { invoiceImportCsv } from "./invoice-import-file.js";
import { settleInvoice } from "../payments/payments.service.js";
import { recordAudit } from "../audit/audit.service.js";
import { loadCancellation, sendCancellationInvoice } from "./invoice-cancellation.js";
import { sendDunningLetter } from "./dunning.js";
import { EInvoiceIncomplete, buildXRechnung, isBusinessInvoice } from "./e-invoice.js";
import { buildDatev, toWindows1252 } from "./datev.js";
import { renderAccountantXlsx } from "./accountant-workbook.js";
import { INVOICE_SETTING_KEYS, loadCompany } from "./invoice-company.js";
import { sendInvoiceMail } from "./invoice-mail.js";
import type { MailAttachment } from "@mon/mailer";
import { sendForTrigger } from "../messages/messages.service.js";
import { assertInvoiceable, billedAmount, invoiceRecipient, outstandingOn, businessToday, cancellationAsInvoice, changeInvoiceStatus, sendInvoicePaidReceipt, draftTotals, prepareFirstIssue, invoiceableOrder, issueInvoice, prefillInvoice, present, quoteOfOrder, stateOf, type InvoiceDraft, type InvoiceRow } from "./invoices.service.js";
import { calendarDay } from "../../lib/schemas.js";

const { invoiceFiles, invoices, orders, salesQuoteFiles } = schema;

/**
 * Invoices (Rechnungen): issued from orders, numbered RE-YYYY-NNNN, sent, paid, reminded, exported.
 *
 * draft → sent → paid, with "overdue" read off a sent invoice's due date and
 * payment undoable; an unpaid invoice can be cancelled, which keeps its number
 * (the sequence stays gap-free) and frees the order for a new one.
 *
 * Issuing an invoice, changing one by hand (paid, unpaid, sent, cancelled)
 * and the DATEV export wait for the owner's approval when the caller's
 * account says so (see the approvals module): the route then answers 202
 * with the request, and nothing is changed until the owner approves.
 */
export const invoicesRouter: Router = Router();

invoicesRouter.use(requireAuth);

const idParam = z.object({ id: z.string().uuid() });
const actorOf = (req: Request) => ({
  actor: { id: req.user!.id, email: req.user!.email },
  ipAddress: req.ip,
  requestId: req.requestId,
});

// ── The customer's own ────────────────────────────────────────────────────

/**
 * The invoices on the signed-in customer's orders, for their account: number
 * and whether it is paid. Drafts are the office's until they are sent.
 */
invoicesRouter.get(
  "/mine",
  asyncHandler(async (req, res) => {
    const rows = await db
      .select({ invoice: invoices, reference: orders.reference })
      .from(invoices)
      .innerJoin(orders, eq(orders.id, invoices.orderId))
      .where(and(eq(orders.userId, req.user!.id), inArray(invoices.status, ["sent", "paid"])))
      .orderBy(desc(invoices.createdAt), desc(invoices.number));

    const today = businessToday();
    res.json({
      invoices: rows.map(({ invoice, reference }) => {
        const full = present(invoice, { orderReference: reference }, today);
        return {
          id: full.id,
          number: full.number,
          orderId: full.orderId,
          orderReference: full.orderReference,
          status: full.status,
          issueDate: full.issueDate,
          dueDate: full.dueDate,
          totalGross: full.totalGross,
          paidAt: full.paidAt,
        };
      }),
    });
  }),
);

/**
 * A customer's own invoice as the PDF the office sends (lib/pdf-kit.ts): only
 * for their own orders and only once it has been sent, as in the list above.
 */
invoicesRouter.get(
  "/mine/:id/pdf",
  validate({ params: idParam }),
  asyncHandler(async (req, res) => {
    const { id } = validatedParams<{ id: string }>(req);
    const [found] = await db
      .select({ invoice: invoices, reference: orders.reference, orderPaid: orders.paidAmount })
      .from(invoices)
      .innerJoin(orders, eq(orders.id, invoices.orderId))
      .where(and(eq(invoices.id, id), eq(orders.userId, req.user!.id), inArray(invoices.status, ["sent", "paid"])))
      .limit(1);
    if (!found) throw AppError.notFound("Invoice");
    const pdf = await renderInvoicePdf({
      invoice: found.invoice,
      orderReference: found.reference,
      outstanding: outstandingOn(found.invoice, found.orderPaid),
    });
    res
      .set({
        "Content-Type": "application/pdf",
        "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(`Rechnung_${found.invoice.number}.pdf`)}`,
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
      })
      .send(pdf);
  }),
);

// ── The office ────────────────────────────────────────────────────────────

/** The invoice details card: bank and tax numbers and the payment term. */
invoicesRouter.get(
  "/settings",
  requirePermission("payments.read"),
  asyncHandler(async (_req, res) => {
    const company = await loadCompany();
    res.json({
      iban: company.iban,
      vatId: company.vatId,
      taxNumber: company.taxNumber,
      paymentTermDays: company.paymentTermDays,
      seller: company.seller,
      keys: INVOICE_SETTING_KEYS,
      present: company.present,
    });
  }),
);

/** Completed or part-paid orders, at a price, that have no live invoice yet. */
invoicesRouter.get(
  "/ready",
  requirePermission("payments.read"),
  asyncHandler(async (_req, res) => {
    const rows = await db
      .select({
        id: orders.id,
        reference: orders.reference,
        status: orders.status,
        contactName: orders.contactName,
        answers: orders.answers,
        // A cancelled order bills its cancellation fee only.
        totalGross: billedAmount,
        scheduledDate: orders.scheduledDate,
        createdAt: orders.createdAt,
      })
      .from(orders)
      .where(
        and(
          // Done, already paid for in part, or cancelled with a fee: see invoiceableOrder.
          invoiceableOrder,
          sql`${billedAmount} > 0`,
          notExists(
            db
              .select({ one: sql`1` })
              .from(invoices)
              .where(and(eq(invoices.orderId, orders.id), ne(invoices.status, "cancelled"))),
          ),
        ),
      )
      .orderBy(desc(orders.createdAt))
      .limit(500);

    res.json({
      orders: rows.map(({ answers, ...row }) => ({ ...row, company: answers?.company?.value?.trim() || null })),
    });
  }),
);

/**
 * Orders holding more money than they bill, newest first: after a
 * cancellation, a reduced price or a payment booked twice. Each is money the
 * customer is owed back; the list keeps it from being forgotten.
 */
invoicesRouter.get(
  "/refunds-due",
  requirePermission("payments.read"),
  asyncHandler(async (_req, res) => {
    const due = sql<string>`coalesce(${orders.paidAmount}, 0) - ${billedAmount}`;
    const rows = await db
      .select({
        id: orders.id,
        reference: orders.reference,
        status: orders.status,
        contactName: orders.contactName,
        answers: orders.answers,
        paidAmount: orders.paidAmount,
        refundDue: sql<string>`(${due})::numeric(12,2)::text`,
      })
      .from(orders)
      .where(sql`${due} > 0`)
      .orderBy(desc(orders.updatedAt))
      .limit(200);
    res.json({ orders: rows.map(({ answers, ...row }) => ({ ...row, company: answers?.company?.value?.trim() || null })) });
  }),
);

invoicesRouter.get(
  "/prefill",
  requirePermission("payments.write"),
  validate({ query: z.object({ orderId: z.string().uuid() }) }),
  asyncHandler(async (req, res) => {
    const { orderId } = validatedQuery<{ orderId: string }>(req);
    res.json({ draft: await prefillInvoice(orderId) });
  }),
);

const isoDay = calendarDay;
const optText = (max: number) => z.string().trim().max(max).optional();
const optDay = z.union([z.literal(""), isoDay]).optional();

const draftSchema = z.object({
  customer: z.object({
    name: z.string().trim().min(1).max(160),
    company: optText(160),
    email: z.union([z.literal(""), z.string().trim().email().max(254)]).optional(),
    phone: optText(40),
    address: optText(300),
    vatId: optText(40),
  }),
  details: z.object({
    customerType: z.enum(["private", "business"]).optional(),
    services: z.array(z.string().trim().max(80)).max(20).optional(),
    serviceFrom: optDay,
    serviceTo: optDay,
    fromAddress: optText(300),
    toAddress: optText(300),
    description: optText(4000),
    notes: optText(2000),
  }),
  lines: z
    .array(
      z.object({
        label: z.string().trim().min(1).max(300),
        detail: optText(300),
        qty: z.coerce.number().min(0.001).max(100_000),
        unit: optText(20),
        unitNet: z.coerce.number().min(-10_000_000).max(10_000_000),
      }),
    )
    .min(1)
    .max(100),
  vatRate: z.coerce.number().min(0).max(100),
  dueDate: isoDay.optional(),
  quoteId: z.string().uuid().nullable().optional(),
});

const datevQuery = datevParams.extend({
  /** The owner's approval for this exact export, when the caller's account needs one. */
  approvalId: z.string().uuid().optional(),
});

const TEMPLATE_WORDS = {
  de: { title: "Rechnungen importieren", sheet: "Import", sub: "Eine Zeile je Auftrag. „Bezahlt am“ ist optional und markiert die Rechnung als bezahlt.", order: "Auftrag", paid: "Bezahlt am" },
  en: { title: "Import invoices", sheet: "Import", sub: "One row per order. “Paid on” is optional and marks the invoice as paid.", order: "Order", paid: "Paid on" },
  ar: { title: "استيراد الفواتير", sheet: "استيراد", sub: "سطر لكل طلب. «تاريخ الدفع» اختياري ويسجّل الفاتورة مدفوعة.", order: "الطلب", paid: "تاريخ الدفع" },
  tr: { title: "Faturaları içe aktar", sheet: "İçe aktarma", sub: "Sipariş başına bir satır. “Ödeme tarihi” isteğe bağlıdır ve faturayı ödenmiş işaretler.", order: "Sipariş", paid: "Ödeme tarihi" },
};

/** The import template, on the shared Excel template: fill it in and upload it again. */
invoicesRouter.get(
  "/import-template",
  requirePermission("payments.read"),
  validate({ query: z.object({ lang: z.enum(["de", "en", "ar", "tr"]).default("de") }) }),
  asyncHandler(async (req, res) => {
    const { lang } = validatedQuery<{ lang: "de" | "en" | "ar" | "tr" }>(req);
    const words = TEMPLATE_WORDS[lang];
    const kit = await brandedWorkbook({ lang, company: await companyDetails() });
    const sheet = kit.sheet(words.sheet, { title: words.title, subtitle: words.sub, columns: 2, landscape: false });
    kit.table(
      sheet,
      6,
      // Wide enough for the hint line above the table to stay readable.
      [{ key: "order", label: words.order, width: 34 }, { key: "paid", label: words.paid, type: "date", width: 44 }],
      [{ order: "UP-2026-000001", paid: null }, { order: "UP-2026-000002", paid: "2026-11-22" }],
      { name: "Import" },
    );
    const file = await kit.finish({ footer: false });
    res
      .set({
        "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent("mon-rechnungen-import-vorlage.xlsx")}`,
        "Cache-Control": "no-store",
      })
      .send(file);
  }),
);

/** One month's invoices as a DATEV booking batch (EXTF CSV). */
invoicesRouter.get(
  "/export/datev",
  requirePermission("payments.read"),
  validate({ query: datevQuery }),
  asyncHandler(async (req, res) => {
    const { approvalId, ...query } = validatedQuery<z.infer<typeof datevQuery>>(req);

    const needsApproval = await ownerApprovalRequired(req.user!.id);
    if (needsApproval && !approvalId) {
      throw new AppError("APPROVAL_REQUIRED", 403, "This export needs the owner's approval. Ask for it first.");
    }
    const [year, month] = query.month.split("-").map(Number) as [number, number];
    const first = `${query.month}-01`;
    const last = new Date(Date.UTC(year, month, 0)).toISOString().slice(0, 10);

    const [invoiceRows, cancellationRows, allRows, company] = await Promise.all([
      // An invoice cancelled after it was sent was issued all the same: it is
      // booked, and its cancellation invoice books it back (GoBD). A draft
      // cancelled before sending never existed for the books.
      db
        .select()
        .from(invoices)
        .where(and(gte(invoices.issueDate, first), lte(invoices.issueDate, last), or(ne(invoices.status, "cancelled"), isNotNull(invoices.sentAt))!)),
      db
        .select({ cancellation: schema.invoiceCancellations, original: { number: invoices.number, details: invoices.details } })
        .from(schema.invoiceCancellations)
        .innerJoin(invoices, eq(invoices.id, schema.invoiceCancellations.invoiceId))
        .where(and(gte(schema.invoiceCancellations.issueDate, first), lte(schema.invoiceCancellations.issueDate, last))),
      // Creation order is number order, and decides the debtor accounts.
      db.select({ number: invoices.number, customer: invoices.customer }).from(invoices).orderBy(asc(invoices.createdAt)),
      loadCompany(),
    ]);
    const monthRows = [...invoiceRows, ...cancellationRows.map((row) => cancellationAsInvoice(row.cancellation, row.original))];

    const isExcel = query.format === "xlsx";
    const file = isExcel ? await renderAccountantXlsx(monthRows, query.month, query.lang ?? "de", company.seller.name ?? "m.on") : toWindows1252(buildDatev(monthRows, allRows, {
      month: query.month,
      company,
      revenueAccount: query.revenueAccount,
      consultant: query.consultant,
      client: query.client,
    }));

    await db.transaction(async (tx) => {
      if (needsApproval && approvalId) {
        await consumeExportApproval(approvalId, req.user!.id, "export.datev", datevPayload(query), tx);
      }
      await recordAudit({
      actor: { id: req.user!.id, email: req.user!.email },
      action: "invoice.datev_exported",
      entityType: "invoice_list",
      entityLabel: query.month,
      changes: {
        page: "invoices",
        format: isExcel ? "Excel (XLSX)" : "DATEV (CSV)",
        ...(isExcel ? { lang: query.lang ?? "de" } : {}),
        filters: { month: query.month, revenueAccount: query.revenueAccount ?? null, consultant: query.consultant ?? null, client: query.client ?? null },
        rows: monthRows.length,
        ...(approvalId ? { approvalId } : {}),
      },
      ipAddress: req.ip,
      requestId: req.requestId,
      }, tx);
    });

    res.setHeader("Cache-Control", "no-store");
    res.setHeader("Content-Type", isExcel ? "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" : "text/csv; charset=windows-1252");
    const filename = isExcel ? `mon-accountant-${query.month}-${query.lang ?? "de"}.xlsx` : `EXTF_Buchungsstapel_${query.month}.csv`;
    res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
    res.send(file);
  }),
);

const listQuery = z.object({
  orderId: z.string().uuid().optional(),
  status: z.enum(["draft", "sent", "overdue", "paid", "cancelled"]).optional(),
  q: z.string().trim().max(100).optional(),
});

/**
 * Invoices, newest number first. An order's own invoices are readable to
 * anyone who may read the order (its detail page shows the invoice status);
 * the whole list is the money screen's.
 */
invoicesRouter.get(
  "/",
  requireAnyPermission("payments.read", "orders.read"),
  validate({ query: listQuery }),
  asyncHandler(async (req, res) => {
    const query = validatedQuery<z.infer<typeof listQuery>>(req);

    if (!query.orderId && !(await requestCan(req, "payments.read"))) {
      throw AppError.insufficientRole("payments.read");
    }

    const today = businessToday();
    const conditions: SQL[] = [];

    if (query.orderId) conditions.push(eq(invoices.orderId, query.orderId));

    if (query.status === "sent") conditions.push(and(eq(invoices.status, "sent"), gte(invoices.dueDate, today))!);
    else if (query.status === "overdue") conditions.push(and(eq(invoices.status, "sent"), lt(invoices.dueDate, today))!);
    else if (query.status) conditions.push(eq(invoices.status, query.status));

    if (query.q) {
      const term = `%${query.q}%`;
      conditions.push(
        or(
          ilike(invoices.number, term),
          ilike(orders.reference, term),
          sql`${invoices.customer}->>'name' ilike ${term}`,
          sql`${invoices.customer}->>'email' ilike ${term}`,
          sql`${invoices.customer}->>'company' ilike ${term}`,
        )!,
      );
    }

    const rows = await db
      .select({ invoice: invoices, reference: orders.reference, orderStatus: orders.status, orderPaid: orders.paidAmount })
      .from(invoices)
      .innerJoin(orders, eq(orders.id, invoices.orderId))
      .where(conditions.length ? and(...conditions) : undefined)
      .orderBy(desc(invoices.createdAt), desc(invoices.number))
      .limit(2000);

    const files = await filesOf(rows.map((row) => row.invoice.id));
    res.json({
      invoices: rows.map(({ invoice, reference, orderStatus, orderPaid }) => ({ ...present(invoice, { orderReference: reference, orderStatus, orderPaid }, today), files: files.get(invoice.id) ?? [] })),
    });
  }),
);

/**
 * Issues the invoice for an order: the next number, today's date, the term's
 * due date. For an account whose invoices wait for the owner, files the
 * request instead (202) — no number is taken and nothing is issued until the
 * owner approves, so a pending invoice never reaches the accountant's export.
 */
invoicesRouter.post(
  "/",
  requirePermission("payments.write"),
  validate({ body: z.object({ orderId: z.string().uuid(), draft: draftSchema.optional() }) }),
  asyncHandler(async (req, res) => {
    const orderId = req.body.orderId as string;
    const draft = req.body.draft as InvoiceDraft | undefined;

    if (await ownerApprovalRequired(req.user!.id)) {
      const [order] = await db
        .select({
          id: orders.id,
          reference: orders.reference,
          status: orders.status,
          totalGross: orders.totalGross,
          contactName: orders.contactName,
          contactEmail: orders.contactEmail,
          billing: orders.billing,
        })
        .from(orders)
        .where(eq(orders.id, orderId))
        .limit(1);
      if (!order) throw AppError.notFound("Order");
      // Refused now, not when the owner approves: nothing to approve otherwise.
      await assertInvoiceable(db, order);

      const [live] = await db
        .select({ number: invoices.number })
        .from(invoices)
        .where(and(eq(invoices.orderId, orderId), ne(invoices.status, "cancelled")))
        .limit(1);
      if (live) throw AppError.conflict("CONFLICT", `This order already has invoice ${live.number}.`);

      const recipient = draft?.customer ?? invoiceRecipient(order);
      const invoiceAmount = draft ? (draftTotals(draft).grossC / 100).toFixed(2) : order.totalGross;
      const approval = await requestApproval(requesterOf(req), "invoice.create", { orderId, amount: order.totalGross, ...(draft ? { draft } : {}) }, {
        action: "create",
        orderId,
        orderReference: order.reference,
        customer: recipient.name,
        customerEmail: recipient.email ?? "",
        amount: invoiceAmount,
      });
      res.status(202).json({ approval: presentApproval(approval) });
      return;
    }

    const row = await issueInvoice(orderId, req.user!.id, actorOf(req), undefined, draft);
    res.status(201).json({ invoice: present(row) });
  }),
);

/** One invoice. Its customer may read it too, once it has been sent to them. */
invoicesRouter.get(
  "/:id",
  validate({ params: idParam }),
  asyncHandler(async (req, res) => {
    const { id } = validatedParams<{ id: string }>(req);
    const [found] = await db
      .select({ invoice: invoices, reference: orders.reference, orderStatus: orders.status, userId: orders.userId })
      .from(invoices)
      .innerJoin(orders, eq(orders.id, invoices.orderId))
      .where(eq(invoices.id, id))
      .limit(1);

    const staff = (await requestCan(req, "payments.read")) || (await requestCan(req, "orders.read"));
    const owner = found?.userId === req.user!.id && (found.invoice.status === "sent" || found.invoice.status === "paid");

    // 404 rather than 403, as for orders: no confirming that someone else's invoice exists.
    if (!found || (!staff && !owner)) throw AppError.notFound("Invoice");

    res.json({ invoice: present(found.invoice, { orderReference: found.reference, orderStatus: found.orderStatus }) });
  }),
);

/**
 * The recipient's address on a draft that was never sent: older bookings
 * gave none, and the office adds it before sending (see /:id/send). A sent
 * invoice is corrected by cancelling it, as before.
 */
invoicesRouter.patch(
  "/:id/address",
  requirePermission("payments.write"),
  validate({ params: idParam, body: z.object({ address: z.string().trim().min(8).max(300) }) }),
  asyncHandler(async (req, res) => {
    const { id } = validatedParams<{ id: string }>(req);
    const { address } = req.body as { address: string };
    const [found] = await db
      .select({ invoice: invoices, reference: orders.reference, orderStatus: orders.status })
      .from(invoices)
      .innerJoin(orders, eq(orders.id, invoices.orderId))
      .where(eq(invoices.id, id))
      .limit(1);
    if (!found) throw AppError.notFound("Invoice");
    if (found.invoice.status !== "draft" || found.invoice.sentAt) {
      throw AppError.unprocessable("Only a draft that was never sent can get a new address. Cancel a sent invoice and issue a new one.");
    }
    const before = found.invoice.customer.address ?? "";
    const [row] = await db
      .update(invoices)
      .set({ customer: { ...found.invoice.customer, address }, updatedAt: new Date() })
      .where(eq(invoices.id, id))
      .returning();
    await recordAudit({ ...actorOf(req), action: "invoice.address_set", entityType: "invoice", entityId: id, entityLabel: found.invoice.number, changes: { address: { from: before, to: address } } });
    res.json({ invoice: present(row!, { orderReference: found.reference, orderStatus: found.orderStatus }) });
  }),
);

const patchBody = z
  .object({
    /** Mark as paid, or undo the payment. */
    paid: z.boolean().optional(),
    /** "sent": handed over some other way than by email; "cancelled": voided. */
    status: z.enum(["sent", "paid", "cancelled"]).optional(),
    /** Why it is cancelled (printed on the cancellation invoice of a sent one). */
    reason: z.string().trim().max(300).optional(),
  })
  .refine((body) => (body.paid === undefined) !== (body.status === undefined), { message: "Send either paid or status." });

/**
 * A hand-made change to an invoice: mark it paid (a cash payment confirmed
 * on site), undo the payment, mark it sent, cancel it. Waits for the owner
 * (202 with the request) when the caller's account says so.
 */
invoicesRouter.patch(
  "/:id",
  requirePermission("payments.write"),
  validate({ params: idParam, body: patchBody }),
  asyncHandler(async (req, res) => {
    const { id } = validatedParams<{ id: string }>(req);
    const body = req.body as z.infer<typeof patchBody>;
    if (body.status === "sent") {
      // Handed over by hand counts as sent: the same rule as emailing it.
      const [target] = await db.select({ customer: invoices.customer }).from(invoices).where(eq(invoices.id, id)).limit(1);
      if (target && !target.customer.address?.trim()) {
        throw AppError.unprocessable("The invoice has no billing address. Add the customer's address first, then send it.", { reason: "INVOICE_ADDRESS_MISSING" });
      }
    }

    if (await ownerApprovalRequired(req.user!.id)) {
      const [found] = await db
        .select({ invoice: invoices, reference: orders.reference })
        .from(invoices)
        .innerJoin(orders, eq(orders.id, invoices.orderId))
        .where(eq(invoices.id, id))
        .limit(1);
      if (!found) throw AppError.notFound("Invoice");

      const change = { ...(body.paid !== undefined ? { paid: body.paid } : {}), ...(body.status !== undefined ? { status: body.status } : {}), ...(body.reason ? { reason: body.reason } : {}) };
      const action = body.paid === true || body.status === "paid" ? "paid" : body.paid === false ? "unpaid" : body.status ?? "unknown";

      const approval = await requestApproval(requesterOf(req), "invoice.status", { invoiceId: id, change }, {
        action,
        invoiceId: id,
        invoiceNumber: found.invoice.number,
        orderId: found.invoice.orderId,
        orderReference: found.reference,
        customer: found.invoice.customer.name,
        amount: found.invoice.totalGross,
        statusNow: stateOf(found.invoice),
      });
      res.status(202).json({ approval: presentApproval(approval) });
      return;
    }

    const [before] = await db.select({ status: invoices.status }).from(invoices).where(eq(invoices.id, id)).limit(1);
    const updated = await db.transaction((tx) => changeInvoiceStatus(tx, id, body, req.user!.id, actorOf(req)));
    // Paid just now: the customer gets the receipt for the rest, after the commit.
    if (before?.status !== "paid" && updated.status === "paid") void sendInvoicePaidReceipt(id).catch(() => {});
    // Cancelled after it was sent: the customer gets the cancellation invoice.
    if (before?.status !== "cancelled" && updated.details?.cancellation) void sendCancellationInvoice(id);

    res.json({ invoice: present(updated) });
  }),
);

const importBody = z.object({
  fileName: z.string().trim().min(1).max(200),
  /** The CSV file's text (UTF-8). The JSON body limit (1 MB) bounds it. */
  csv: z.string().min(1).max(900_000),
  /** Only check the file and say what it would do; change nothing, file nothing. */
  preview: z.boolean().default(false),
});

const importUpload = multer({ storage: multer.memoryStorage(), defParamCharset: "utf8", limits: { fileSize: 10 * 1024 * 1024, files: 1, fields: 1, fieldSize: 10, parts: 2 } }).single("file");
const receiveImport: RequestHandler = (req, res, next) => {
  if (!req.is("multipart/form-data")) return next();
  importUpload(req, res, (error: unknown) => {
    if (error) return next(error instanceof multer.MulterError && error.code === "LIMIT_FILE_SIZE"
      ? new AppError("PAYLOAD_TOO_LARGE", 413, "File exceeds 10 MB.") : AppError.badRequest("The upload could not be read."));
    if (!req.file?.size) return next(AppError.badRequest("Choose a file."));
    const preview = req.body.preview;
    if (preview !== undefined && preview !== "true" && preview !== "false") return next(AppError.badRequest("Invalid preview option."));
    invoiceImportCsv(req.file.buffer, req.file.originalname).then((csv) => {
      req.body = { fileName: req.file!.originalname, csv, preview: preview === "true" };
      next();
    }).catch(next);
  });
};

/**
 * Importing invoices from CSV or XLSX (see invoice-import.ts for the columns).
 *
 * The file is checked completely first; a file with any wrong line is refused
 * with every problem listed (422), and nothing happens. A good file is, for
 * the owner, carried out at once in one transaction; for anyone else it waits
 * for the owner's approval (202) — imports are never optional.
 */
invoicesRouter.post(
  "/import",
  requirePermission("payments.write"),
  uploadRateLimit,
  receiveImport,
  validate({ body: importBody }),
  asyncHandler(async (req, res) => {
    const body = req.body as z.infer<typeof importBody>;
    const parsed = parseInvoiceCsv(body.csv);
    // Every problem of the file at once — the lines that don't read and the
    // orders that can't be invoiced — so it is fixed in one go.
    const planned = await planInvoiceImport(parsed.rows);
    const problems = [...parsed.problems, ...planned.problems].sort((a, b) => a.line - b.line);

    if (problems.length > 0) {
      throw AppError.unprocessable(`The file has ${problems.length} problem(s); nothing was imported.`, { problems });
    }

    const total = planned.plan.reduce((sum, row) => sum + Math.round(Number(row.amount) * 100), 0) / 100;
    if (body.preview) {
      res.json({ plan: planned.plan, total: total.toFixed(2), needsApproval: await ownerApprovalRequired(req.user!.id) });
      return;
    }

    if (await ownerApprovalRequired(req.user!.id)) {
      const approval = await requestApproval(requesterOf(req), "import.invoices", { fileName: body.fileName, rows: storedRows(parsed.rows), expected: importApprovalRows(planned.plan) }, {
        page: "invoices",
        format: req.file?.originalname.toLowerCase().endsWith(".xlsx") ? "XLSX" : "CSV",
        fileName: body.fileName,
        rows: planned.plan.length,
        amount: total.toFixed(2),
        orders: planned.plan.slice(0, 20).map((row) => row.reference),
      });
      res.status(202).json({ approval: presentApproval(approval) });
      return;
    }

    const outcome = await db.transaction(async (tx) => {
      const context = actorOf(req);
      const result = await runInvoiceImport(tx, parsed.rows, req.user!.id, context);
      await recordAudit(
        {
          ...context,
          action: "invoice.imported",
          entityType: "invoice_list",
          entityLabel: body.fileName,
          changes: {
            page: "invoices",
            format: req.file?.originalname.toLowerCase().endsWith(".xlsx") ? "XLSX" : "CSV",
            fileName: body.fileName,
            rows: parsed.rows.length,
            invoices: result.done.map((item) => `${item.invoiceNumber} (${item.action})`),
          },
        },
        tx,
      );
      return result;
    });

    res.status(201).json({ imported: outcome.done.length, invoices: outcome.done });
  }),
);

async function filesOf(ids: string[]) {
  const map = new Map<string, { id: string; name: string; contentType: string; bytes: number; createdAt: Date }[]>();
  if (ids.length === 0) return map;
  const rows = await db
    .select({ id: invoiceFiles.id, invoiceId: invoiceFiles.invoiceId, name: invoiceFiles.name, contentType: invoiceFiles.contentType, bytes: invoiceFiles.bytes, createdAt: invoiceFiles.createdAt })
    .from(invoiceFiles)
    .where(inArray(invoiceFiles.invoiceId, ids))
    .orderBy(asc(invoiceFiles.createdAt));
  for (const { invoiceId, ...file } of rows) map.set(invoiceId, [...(map.get(invoiceId) ?? []), file]);
  return map;
}

async function invoiceWithReference(id: string) {
  const [found] = await db
    .select({ invoice: invoices, reference: orders.reference, orderPaid: orders.paidAmount })
    .from(invoices)
    .innerJoin(orders, eq(orders.id, invoices.orderId))
    .where(eq(invoices.id, id))
    .limit(1);
  if (!found) throw AppError.notFound("Invoice");
  return found;
}

const INVOICE_FILE_MAX_BYTES = 10 * 1024 * 1024;
const ATTACHMENTS_MAX_BYTES = 20 * 1024 * 1024;
const fileParams = z.object({ id: z.string().uuid(), fileId: z.string().uuid() });

const parseInvoiceFile = multer({
  storage: multer.memoryStorage(),
  defParamCharset: "utf8",
  limits: { fileSize: INVOICE_FILE_MAX_BYTES, files: 1, fields: 0, parts: 1 },
}).single("file");

const receiveInvoiceFile: RequestHandler = (req, res, next) => {
  parseInvoiceFile(req, res, (error: unknown) => {
    if (!error) return next();
    if (error instanceof multer.MulterError && error.code === "LIMIT_FILE_SIZE") {
      return next(new AppError("PAYLOAD_TOO_LARGE", 413, "FILE_TOO_LARGE"));
    }
    next(AppError.badRequest("The file could not be read."));
  });
};

invoicesRouter.post(
  "/:id/files",
  requirePermission("payments.write"),
  uploadRateLimit,
  validate({ params: idParam }),
  receiveInvoiceFile,
  asyncHandler(async (req, res) => {
    const { id } = validatedParams<{ id: string }>(req);
    const file = req.file;
    if (!file || file.size === 0) throw AppError.badRequest("Choose a file.");
    const format = detectOfficeFile(file.buffer, file.originalname, PDF_AND_EXCEL);
    if (!format) throw AppError.unprocessable("Only PDF and Excel files can be added.", { field: "file" });
    const { invoice } = await invoiceWithReference(id);
    const name = officeFileName(file.originalname, format);

    await db.transaction(async (tx) => {
      await tx.insert(invoiceFiles).values({ invoiceId: id, name, contentType: format.contentType, bytes: file.size, data: file.buffer, uploadedBy: req.user!.id });
      await recordAudit({ ...actorOf(req), action: "invoice.file_added", entityType: "invoice", entityId: id, entityLabel: invoice.number, changes: { file: name } }, tx);
    });

    res.status(201).json({ files: (await filesOf([id])).get(id) ?? [] });
  }),
);

invoicesRouter.get(
  "/:id/files/:fileId",
  requirePermission("payments.read"),
  validate({ params: fileParams }),
  asyncHandler(async (req, res) => {
    const { id, fileId } = validatedParams<z.infer<typeof fileParams>>(req);
    const [file] = await db.select().from(invoiceFiles).where(and(eq(invoiceFiles.id, fileId), eq(invoiceFiles.invoiceId, id))).limit(1);
    if (!file) throw AppError.notFound("File");
    res
      .set({
        "Content-Type": file.contentType,
        "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(file.name)}`,
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
      })
      .send(file.data);
  }),
);

invoicesRouter.delete(
  "/:id/files/:fileId",
  requirePermission("payments.write"),
  validate({ params: fileParams }),
  asyncHandler(async (req, res) => {
    const { id, fileId } = validatedParams<z.infer<typeof fileParams>>(req);
    const { invoice } = await invoiceWithReference(id);
    await db.transaction(async (tx) => {
      const [removed] = await tx.delete(invoiceFiles).where(and(eq(invoiceFiles.id, fileId), eq(invoiceFiles.invoiceId, id))).returning({ name: invoiceFiles.name });
      if (!removed) throw AppError.notFound("File");
      await recordAudit({ ...actorOf(req), action: "invoice.file_removed", entityType: "invoice", entityId: id, entityLabel: invoice.number, changes: { file: removed.name } }, tx);
    });
    res.json({ files: (await filesOf([id])).get(id) ?? [] });
  }),
);

async function quoteFilesFor(invoice: InvoiceRow) {
  const quoteId = invoice.quoteId ?? (await quoteOfOrder(db, invoice.orderId))?.id ?? null;
  if (!quoteId) return { quote: null, files: [] };
  const [quote] = await db.select({ id: schema.salesQuotes.id, number: schema.salesQuotes.number }).from(schema.salesQuotes).where(eq(schema.salesQuotes.id, quoteId)).limit(1);
  if (!quote) return { quote: null, files: [] };
  const files = await db
    .select({ id: salesQuoteFiles.id, name: salesQuoteFiles.name, contentType: salesQuoteFiles.contentType, bytes: salesQuoteFiles.bytes, kind: salesQuoteFiles.kind })
    .from(salesQuoteFiles)
    // The customer's own photos are not invoice attachments.
    .where(and(eq(salesQuoteFiles.quoteId, quote.id), ne(salesQuoteFiles.kind, "photo")))
    .orderBy(asc(salesQuoteFiles.createdAt));
  return { quote, files };
}

invoicesRouter.get(
  "/:id/attachments",
  requirePermission("payments.read"),
  validate({ params: idParam }),
  asyncHandler(async (req, res) => {
    const { id } = validatedParams<{ id: string }>(req);
    const { invoice } = await invoiceWithReference(id);
    const own = (await filesOf([id])).get(id) ?? [];
    const quoted = await quoteFilesFor(invoice);
    res.json({ pdf: `Rechnung_${invoice.number}.pdf`, files: own, quote: quoted.quote ? { ...quoted.quote, files: quoted.files } : null });
  }),
);

const exportQuery = z.object({ format: z.enum(["pdf", "xlsx", "xml"]), approvalId: z.string().uuid().optional(), variant: z.enum(["invoice", "cancellation"]).default("invoice") });

invoicesRouter.get(
  "/:id/export",
  requirePermission("payments.read"),
  validate({ params: idParam, query: exportQuery }),
  asyncHandler(async (req, res) => {
    const { id } = validatedParams<{ id: string }>(req);
    const { format, approvalId, variant } = validatedQuery<z.infer<typeof exportQuery>>(req);
    const document = await resolveExportDocument(req, { document: "invoice", id });
    const needsApproval = await ownerApprovalRequired(req.user!.id);
    if (needsApproval && !approvalId) throw new AppError("APPROVAL_REQUIRED", 403, "Ask the owner to approve this document first.");

    // The cancellation invoice of a cancelled one goes out under the same
    // approval as the invoice itself: it is the same document's other half.
    const cancellation = variant === "cancellation" ? await loadCancellation(id) : null;
    if (variant === "cancellation" && !cancellation) throw AppError.notFound("Cancellation invoice");
    const { invoice, reference, orderPaid } = cancellation
      ? { invoice: cancellation.document, reference: cancellation.orderReference, orderPaid: null }
      : await invoiceWithReference(id);
    let data: Buffer;
    try {
      data =
        format === "pdf" ? await renderInvoicePdf({ invoice, orderReference: reference, outstanding: cancellation ? "0.00" : outstandingOn(invoice, orderPaid) })
        : format === "xml" ? Buffer.from(buildXRechnung(invoice, reference), "utf8")
        : await renderInvoiceXlsx({ invoice, orderReference: reference });
    } catch (error) {
      // The e-invoice needs company and customer details a PDF can do without: say which.
      if (error instanceof EInvoiceIncomplete) throw AppError.unprocessable(error.message, { missing: error.missing });
      throw error;
    }

    await db.transaction(async (tx) => {
      if (needsApproval && approvalId) await consumeExportApproval(approvalId, req.user!.id, "export.document", document.payload, tx);
      await recordAudit({
        ...actorOf(req),
        action: "document.exported",
        entityType: "invoice",
        entityId: id,
        entityLabel: invoice.number,
        changes: { page: "invoices", format: format === "pdf" ? "PDF" : format === "xml" ? "XRechnung" : "Excel", filters: { id }, ...(approvalId ? { approvalId } : {}) },
      }, tx);
    });

    const name = format === "xml" ? `XRechnung_${invoice.number}.xml` : `${cancellation ? "Stornorechnung" : "Rechnung"}_${invoice.number}.${format}`;
    res
      .set({
        "Content-Type": format === "pdf" ? "application/pdf" : format === "xml" ? "application/xml; charset=utf-8" : "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(name)}`,
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
      })
      .send(data);
  }),
);

const sendBody = z
  .object({
    attachPdf: z.boolean().default(true),
    files: z.array(z.object({ source: z.enum(["invoice", "quote"]), id: z.string().uuid() })).max(50).optional(),
  })
  .prefault({});

async function attachmentsFor(invoice: InvoiceRow, reference: string | null, orderPaid: string | null, choice: z.infer<typeof sendBody>): Promise<MailAttachment[]> {
  const attachments: MailAttachment[] = [];
  if (choice.attachPdf) {
    attachments.push({
      filename: `Rechnung_${invoice.number}.pdf`,
      content: await renderInvoicePdf({ invoice, orderReference: reference, outstanding: outstandingOn(invoice, orderPaid) }),
      contentType: "application/pdf",
    });
  }
  // A business customer gets the e-invoice (XRechnung) with it. When company
  // or customer details it needs are missing, the PDF still goes and the
  // dashboard's XRechnung download says what to fill in.
  if (isBusinessInvoice(invoice)) {
    try {
      attachments.push({ filename: `XRechnung_${invoice.number}.xml`, content: Buffer.from(buildXRechnung(invoice, reference), "utf8"), contentType: "application/xml" });
    } catch (error) {
      if (!(error instanceof EInvoiceIncomplete)) throw error;
      logger.warn({ invoice: invoice.number, missing: error.missing }, "Invoice sent without its XRechnung");
    }
  }

  const quoted = await quoteFilesFor(invoice);
  const wanted = (source: "invoice" | "quote", id: string) => !choice.files || choice.files.some((file) => file.source === source && file.id === id);
  const ownIds = ((await filesOf([invoice.id])).get(invoice.id) ?? []).map((file) => file.id).filter((fileId) => wanted("invoice", fileId));
  const quoteIds = quoted.files.map((file) => file.id).filter((fileId) => wanted("quote", fileId));

  const own = ownIds.length ? await db.select({ name: invoiceFiles.name, contentType: invoiceFiles.contentType, data: invoiceFiles.data }).from(invoiceFiles).where(inArray(invoiceFiles.id, ownIds)) : [];
  const fromQuote = quoteIds.length ? await db.select({ name: salesQuoteFiles.name, contentType: salesQuoteFiles.contentType, data: salesQuoteFiles.data }).from(salesQuoteFiles).where(inArray(salesQuoteFiles.id, quoteIds)) : [];
  for (const file of [...own, ...fromQuote]) attachments.push({ filename: file.name, content: Buffer.from(file.data), contentType: file.contentType });

  const total = attachments.reduce((sum, file) => sum + file.content.length, 0);
  if (total > ATTACHMENTS_MAX_BYTES) throw AppError.unprocessable("The attachments are larger than 20 MB together. Leave some out.", { field: "files" });
  return attachments;
}

/** The order's language decides the email's; the invoice itself is German. */
async function orderLocale(orderId: string): Promise<string> {
  const [order] = await db.select({ locale: orders.locale }).from(orders).where(eq(orders.id, orderId)).limit(1);
  return order?.locale ?? "de";
}

const mailFailed = () =>
  new AppError("SERVICE_UNAVAILABLE", 503, "The email could not be sent. Nothing was changed; try again in a moment.");

/** Emails the invoice to the customer and marks it sent. Sending again resends it. */
invoicesRouter.post(
  "/:id/send",
  requirePermission("payments.write"),
  validate({ params: idParam, body: sendBody }),
  asyncHandler(async (req, res) => {
    const { id } = validatedParams<{ id: string }>(req);
    const choice = req.body as z.infer<typeof sendBody>;
    // One send at a time per invoice: a double click mails it once.
    await singleFlight(`invoice-send:${id}`, async () => {
      const found = await invoiceWithReference(id);
      const { reference } = found;
      let invoice = found.invoice;
      if (invoice.status === "cancelled") throw AppError.unprocessable("A cancelled invoice cannot be sent.");
      if (!invoice.customer.email) throw AppError.unprocessable("The customer has no email address.");
      // An invoice names its recipient's full address (§ 14 UStG): none goes out without one.
      if (!invoice.customer.address?.trim()) {
        throw AppError.unprocessable("The invoice has no billing address. Add the customer's address first, then send it.", { reason: "INVOICE_ADDRESS_MISSING" });
      }
      // On its first sending a draft takes the seller as Settings has it now
      // and a due date that has not already passed (see prepareFirstIssue).
      const issue = await prepareFirstIssue(db, invoice);
      if (issue) invoice = { ...invoice, ...issue };
      const attachments = await attachmentsFor(invoice, reference, found.orderPaid, choice);

      // Sent before the row changes: an invoice must not read "sent" when the
      // email never left.
      const mail = await sendInvoiceMail("invoice", invoice, await orderLocale(invoice.orderId), attachments).catch(() => {
        throw mailFailed();
      });

      const now = new Date();
      const row = await db.transaction(async (tx) => {
        await tx
          .update(invoices)
          .set({
            sentAt: sql`coalesce(${invoices.sentAt}, ${now.toISOString()}::timestamptz)`,
            status: sql`case when ${invoices.status} = 'draft' then 'sent' else ${invoices.status} end`,
            dueDate: invoice.dueDate,
            seller: invoice.seller,
            updatedAt: now,
          })
          .where(eq(invoices.id, id));
        // An order already paid in full (cash on the day) is not sent as owing.
        await settleInvoice(tx, invoice.orderId, actorOf(req));
        const [updated] = await tx.select().from(invoices).where(eq(invoices.id, id)).limit(1);
        return updated;
      });

      await recordAudit({
        ...actorOf(req),
        action: "invoice.sent",
        entityType: "invoice",
        entityId: id,
        changes: { number: invoice.number, to: mail.to, delivered: mail.sent.delivered, attachments: attachments.map((file) => file.filename) },
      });

      // The office's own messages on "invoice sent" (Customer messages). The
      // built-in one is the invoice email above, so it is left out here. Never
      // fails the request: the invoice has gone out either way.
      try {
        await sendForTrigger("invoice_sent", invoice.orderId, { invoiceId: invoice.id, skipKeys: ["invoice_sent"] });
      } catch (error) {
        logger.error({ err: error, invoiceId: invoice.id }, "Customer messages on invoice sent failed");
      }

      res.json({ invoice: present(row!), mail: { to: mail.to, delivered: mail.sent.delivered, driver: mail.sent.via } });
    });
  }),
);

/** A payment reminder for a sent (or overdue) invoice; counts the reminders. */
invoicesRouter.post(
  "/:id/remind",
  requirePermission("payments.write"),
  validate({ params: idParam }),
  asyncHandler(async (req, res) => {
    const { id } = validatedParams<{ id: string }>(req);
    // Shares the send lock: two clicks must not post two dunning stages at once.
    await singleFlight(`invoice-send:${id}`, async () => {
      const { invoice, reference } = await invoiceWithReference(id);
      if (invoice.status !== "sent") throw AppError.unprocessable("Only a sent, unpaid invoice can be reminded.");
      if (!invoice.customer.email) throw AppError.unprocessable("The customer has no email address.");
      // The next letter in line: the reminder, then the first, then the final Mahnung.
      const stage = invoice.remindersSent + 1;
      if (stage > 3) throw AppError.unprocessable("The final dunning notice has already been sent.");

      const { invoice: row, mail } = await sendDunningLetter(invoice, reference, stage as 1 | 2 | 3, { ...actorOf(req), manual: true }).catch(() => {
        throw mailFailed();
      });

      res.json({ invoice: present(row), stage, mail: { to: mail.to, delivered: mail.sent.delivered, driver: mail.sent.via } });
    });
  }),
);
