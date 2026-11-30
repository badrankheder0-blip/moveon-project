import { db, schema } from "@mon/db";
import { and, asc, desc, eq, gt, gte, ilike, inArray, lt, lte, ne, notExists, or, sql, type SQL } from "drizzle-orm";
import { Router, type Request } from "express";
import { z } from "zod";

import { AppError } from "../../lib/errors.js";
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
import { recordAudit } from "../audit/audit.service.js";
import { buildDatev, toWindows1252 } from "./datev.js";
import { INVOICE_SETTING_KEYS, loadCompany } from "./invoice-company.js";
import { sendInvoiceMail } from "./invoice-mail.js";
import { sendForTrigger } from "../messages/messages.service.js";
import { businessToday, changeInvoiceStatus, issueInvoice, present, stateOf } from "./invoices.service.js";

const { invoices, orders } = schema;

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
      .orderBy(desc(invoices.createdAt));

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

/** Confirmed or completed orders, at a price, that have no live invoice yet. */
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
        totalGross: orders.totalGross,
        scheduledDate: orders.scheduledDate,
        createdAt: orders.createdAt,
      })
      .from(orders)
      .where(
        and(
          inArray(orders.status, ["confirmed", "completed"]),
          gt(orders.totalGross, "0"),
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

const datevQuery = datevParams.extend({
  /** The owner's approval for this exact export, when the caller's account needs one. */
  approvalId: z.string().uuid().optional(),
});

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

    const [monthRows, allRows, company] = await Promise.all([
      db
        .select()
        .from(invoices)
        .where(and(gte(invoices.issueDate, first), lte(invoices.issueDate, last), ne(invoices.status, "cancelled"))),
      // Creation order is number order, and decides the debtor accounts.
      db.select({ number: invoices.number, customer: invoices.customer }).from(invoices).orderBy(asc(invoices.createdAt)),
      loadCompany(),
    ]);

    const csv = buildDatev(monthRows, allRows, {
      month: query.month,
      company,
      revenueAccount: query.revenueAccount,
      consultant: query.consultant,
      client: query.client,
    });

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
        format: "DATEV (CSV)",
        filters: { month: query.month, revenueAccount: query.revenueAccount ?? null, consultant: query.consultant ?? null, client: query.client ?? null },
        rows: monthRows.length,
        ...(approvalId ? { approvalId } : {}),
      },
      ipAddress: req.ip,
      requestId: req.requestId,
      }, tx);
    });

    res.setHeader("Cache-Control", "no-store");
    res.setHeader("Content-Type", "text/csv; charset=windows-1252");
    res.setHeader("Content-Disposition", `attachment; filename="EXTF_Buchungsstapel_${query.month}.csv"`);
    res.send(toWindows1252(csv));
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
      .select({ invoice: invoices, reference: orders.reference, orderStatus: orders.status })
      .from(invoices)
      .innerJoin(orders, eq(orders.id, invoices.orderId))
      .where(conditions.length ? and(...conditions) : undefined)
      .orderBy(desc(invoices.createdAt))
      .limit(2000);

    res.json({
      invoices: rows.map(({ invoice, reference, orderStatus }) => present(invoice, { orderReference: reference, orderStatus }, today)),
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
  validate({ body: z.object({ orderId: z.string().uuid() }) }),
  asyncHandler(async (req, res) => {
    const orderId = req.body.orderId as string;

    if (await ownerApprovalRequired(req.user!.id)) {
      const [order] = await db
        .select({
          id: orders.id,
          reference: orders.reference,
          status: orders.status,
          totalGross: orders.totalGross,
          contactName: orders.contactName,
          contactEmail: orders.contactEmail,
        })
        .from(orders)
        .where(eq(orders.id, orderId))
        .limit(1);
      if (!order) throw AppError.notFound("Order");

      const [live] = await db
        .select({ number: invoices.number })
        .from(invoices)
        .where(and(eq(invoices.orderId, orderId), ne(invoices.status, "cancelled")))
        .limit(1);
      if (live) throw AppError.conflict("CONFLICT", `This order already has invoice ${live.number}.`);

      const approval = await requestApproval(requesterOf(req), "invoice.create", { orderId, amount: order.totalGross }, {
        action: "create",
        orderId,
        orderReference: order.reference,
        customer: order.contactName,
        customerEmail: order.contactEmail,
        amount: order.totalGross,
      });
      res.status(202).json({ approval: presentApproval(approval) });
      return;
    }

    const row = await issueInvoice(orderId, req.user!.id, actorOf(req));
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

const patchBody = z
  .object({
    /** Mark as paid, or undo the payment. */
    paid: z.boolean().optional(),
    /** "sent": handed over some other way than by email; "cancelled": voided. */
    status: z.enum(["sent", "paid", "cancelled"]).optional(),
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

    if (await ownerApprovalRequired(req.user!.id)) {
      const [found] = await db
        .select({ invoice: invoices, reference: orders.reference })
        .from(invoices)
        .innerJoin(orders, eq(orders.id, invoices.orderId))
        .where(eq(invoices.id, id))
        .limit(1);
      if (!found) throw AppError.notFound("Invoice");

      const change = { ...(body.paid !== undefined ? { paid: body.paid } : {}), ...(body.status !== undefined ? { status: body.status } : {}) };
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

    const updated = await db.transaction((tx) => changeInvoiceStatus(tx, id, body, req.user!.id, actorOf(req)));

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

/**
 * Importing invoices from a CSV file (see invoice-import.ts for the format).
 *
 * The file is checked completely first; a file with any wrong line is refused
 * with every problem listed (422), and nothing happens. A good file is, for
 * the owner, carried out at once in one transaction; for anyone else it waits
 * for the owner's approval (202) — imports are never optional.
 */
invoicesRouter.post(
  "/import",
  requirePermission("payments.write"),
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
        format: "CSV",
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
            format: "CSV",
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
  validate({ params: idParam }),
  asyncHandler(async (req, res) => {
    const { id } = validatedParams<{ id: string }>(req);
    const [invoice] = await db.select().from(invoices).where(eq(invoices.id, id)).limit(1);
    if (!invoice) throw AppError.notFound("Invoice");
    if (invoice.status === "cancelled") throw AppError.unprocessable("A cancelled invoice cannot be sent.");
    if (!invoice.customer.email) throw AppError.unprocessable("The customer has no email address.");

    // Sent before the row changes: an invoice must not read "sent" when the
    // email never left.
    const mail = await sendInvoiceMail("invoice", invoice, await orderLocale(invoice.orderId)).catch(() => {
      throw mailFailed();
    });

    const now = new Date();
    const [row] = await db
      .update(invoices)
      .set({
        sentAt: sql`coalesce(${invoices.sentAt}, ${now.toISOString()}::timestamptz)`,
        status: sql`case when ${invoices.status} = 'draft' then 'sent' else ${invoices.status} end`,
        updatedAt: now,
      })
      .where(eq(invoices.id, id))
      .returning();

    await recordAudit({
      ...actorOf(req),
      action: "invoice.sent",
      entityType: "invoice",
      entityId: id,
      changes: { number: invoice.number, to: mail.to, delivered: mail.sent.delivered },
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
  }),
);

/** A payment reminder for a sent (or overdue) invoice; counts the reminders. */
invoicesRouter.post(
  "/:id/remind",
  requirePermission("payments.write"),
  validate({ params: idParam }),
  asyncHandler(async (req, res) => {
    const { id } = validatedParams<{ id: string }>(req);
    const [invoice] = await db.select().from(invoices).where(eq(invoices.id, id)).limit(1);
    if (!invoice) throw AppError.notFound("Invoice");
    if (invoice.status !== "sent") throw AppError.unprocessable("Only a sent, unpaid invoice can be reminded.");
    if (!invoice.customer.email) throw AppError.unprocessable("The customer has no email address.");

    const mail = await sendInvoiceMail("reminder", invoice, await orderLocale(invoice.orderId)).catch(() => {
      throw mailFailed();
    });

    const now = new Date();
    const [row] = await db
      .update(invoices)
      .set({ remindersSent: sql`${invoices.remindersSent} + 1`, lastReminderAt: now, updatedAt: now })
      .where(eq(invoices.id, id))
      .returning();

    await recordAudit({
      ...actorOf(req),
      action: "invoice.reminded",
      entityType: "invoice",
      entityId: id,
      changes: { number: invoice.number, to: mail.to, reminders: row!.remindersSent },
    });

    res.json({ invoice: present(row!), mail: { to: mail.to, delivered: mail.sent.delivered, driver: mail.sent.via } });
  }),
);
