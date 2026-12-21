import { env } from "@mon/config";
import { toCalendarDate, toLocale } from "@mon/core";
import { db, schema } from "@mon/db";
import { and, asc, desc, eq, ilike, inArray, isNotNull, or, sql, type SQL } from "drizzle-orm";
import { Router, type Request, type RequestHandler } from "express";
import multer from "multer";
import { z } from "zod";

import { AppError } from "../../lib/errors.js";
import { singleFlight } from "../../lib/single-flight.js";
import { PDF_AND_EXCEL, detectOfficeFile, officeFileName } from "../../lib/office-files.js";
import { mailer } from "../../lib/mailer.js";
import { asyncHandler } from "../../middleware/error-handler.js";
import { requireAuth } from "../../middleware/require-auth.js";
import { uploadRateLimit } from "../../middleware/rate-limit.js";
import { requirePermission } from "../../middleware/require-permission.js";
import { validate, validatedParams, validatedQuery } from "../../middleware/validate.js";
import { diffFields, recordAudit } from "../audit/audit.service.js";
import { notifyTeamOffer } from "../crew/team-offers.js";
import { assertServedAddresses } from "../zones/zones.service.js";
import { assertDaysOpen } from "../availability/availability.service.js";
import { sendForTrigger } from "../messages/messages.service.js";
import {
  QUOTE_SOURCES,
  QUOTE_STATUSES,
  businessDay,
  companyDetails,
  createOrderFromQuote,
  defaultVatRate,
  guessService,
  nextQuoteNumber,
  legacyQuoteVat,
  priceQuoteLines,
  quoteTotals,
  type SalesQuoteRow,
} from "./sales-quotes.service.js";
import { renderSalesQuotePdf } from "./sales-quote-pdf.js";
import { greetingName, joinName, nameParts } from "../../lib/names.js";
import { calendarDay } from "../../lib/schemas.js";

const { leads, orders, salesQuoteFiles, salesQuotes, services, users } = schema;

type Reader = Pick<typeof db, "select">;

/**
 * The language the customer gets this quote, and the booking it becomes, in:
 * the one they asked in on the website, else their lead's, else their
 * account's, else German. A website request used to fall straight through to
 * German, so a customer who booked in Arabic got the quote in German.
 */
async function quoteLocale(
  reader: Reader,
  quote: { locale: string | null; leadId: string | null; customerUserId: string | null },
): Promise<ReturnType<typeof toLocale>> {
  if (quote.locale) return toLocale(quote.locale);
  if (quote.leadId) {
    const [lead] = await reader.select({ locale: leads.locale }).from(leads).where(eq(leads.id, quote.leadId)).limit(1);
    if (lead?.locale) return toLocale(lead.locale);
  }
  if (quote.customerUserId) {
    const [user] = await reader.select({ locale: users.locale }).from(users).where(eq(users.id, quote.customerUserId)).limit(1);
    if (user?.locale) return toLocale(user.locale);
  }
  return toLocale("de");
}

/**
 * Quotes & site visits: hand-priced quotes (Angebote) that become orders when accepted.
 *
 * request → visit → sent → accepted (creates a confirmed order) · declined,
 * and accepted or declined can be reopened. Reading needs `quotes.read`;
 * everything that changes a quote needs `orders.write`, because a quote is the
 * start of an order and its acceptance creates one.
 */
export const salesQuotesRouter: Router = Router();

salesQuotesRouter.use(requireAuth);

const READ = requirePermission("quotes.read");
const WRITE = requirePermission("orders.write");

const idParams = z.object({ id: z.string().uuid() });
type IdParams = z.infer<typeof idParams>;

/** A quote as the dashboard reads it: the row, plus the booking and the message it is linked to. */
async function loadQuotes(where?: SQL) {
  const rows = await db
    .select({ quote: salesQuotes, orderReference: orders.reference, leadKind: leads.kind })
    .from(salesQuotes)
    .leftJoin(orders, eq(orders.id, salesQuotes.orderId))
    .leftJoin(leads, eq(leads.id, salesQuotes.leadId))
    .where(where)
    .orderBy(desc(salesQuotes.createdAt))
    .limit(1000);

  const ids = rows.map((row) => row.quote.id);
  const files = ids.length
    ? await db
        .select({
          id: salesQuoteFiles.id,
          quoteId: salesQuoteFiles.quoteId,
          kind: salesQuoteFiles.kind,
          name: salesQuoteFiles.name,
          contentType: salesQuoteFiles.contentType,
          bytes: salesQuoteFiles.bytes,
          createdAt: salesQuoteFiles.createdAt,
        })
        .from(salesQuoteFiles)
        .where(inArray(salesQuoteFiles.quoteId, ids))
        .orderBy(asc(salesQuoteFiles.createdAt))
    : [];

  return rows.map(({ quote, orderReference, leadKind }) => ({
    ...quote,
    legacyVat: legacyQuoteVat(quote.lines, quote.status),
    order: quote.orderId && orderReference ? { id: quote.orderId, reference: orderReference } : null,
    lead: quote.leadId && leadKind ? { id: quote.leadId, kind: leadKind } : null,
    files: files.filter((file) => file.quoteId === quote.id).map(({ quoteId: _quoteId, ...file }) => file),
  }));
}

async function loadQuote(id: string) {
  const [quote] = await loadQuotes(eq(salesQuotes.id, id));
  if (!quote) throw AppError.notFound("Quote");
  return quote;
}

async function rowFor(id: string): Promise<SalesQuoteRow> {
  const [row] = await db.select().from(salesQuotes).where(eq(salesQuotes.id, id)).limit(1);
  if (!row) throw AppError.notFound("Quote");
  return row;
}

/**
 * The quote as the customer receives it: the PDF on the shared letterhead
 * (sales-quote-pdf.ts). Sent with the email and opened from the dashboard.
 */
export async function salesQuotePdf(quote: SalesQuoteRow, locale: Awaited<ReturnType<typeof quoteLocale>>, issuedAt: Date) {
  const totals = quoteTotals(quote.lines, quote.vatRate, quote.status);
  const company = await companyDetails();
  const named = await db.select({ key: services.key, name: services.name }).from(services);
  const groupOf = (key: string | null | undefined) => {
    if (!key) return null;
    const name = named.find((row) => row.key === key)?.name;
    return name?.[locale] || name?.de || key;
  };
  const pdf = await renderSalesQuotePdf({
    number: quote.number,
    issuedAt,
    validUntil: quote.validUntil ?? null,
    customer: { name: quote.customerName, firstName: quote.customerFirstName, company: quote.company ?? null, address: quote.address ?? null },
    lines: quote.lines.map((line) => ({ description: line.description, qty: Number(line.qty) || 0, unitNet: Number(line.unitNet) || 0, group: groupOf(line.service) })),
    vatRate: Number(quote.vatRate) || 0,
    totals,
    company,
  });
  return { pdf, company, groupOf };
}

/** The saved quote's PDF, for the dashboard's "PDF" button. */
export async function salesQuotePdfById(id: string) {
  const quote = await rowFor(id);
  return (await salesQuotePdf(quote, await quoteLocale(db, quote), quote.sentAt ?? new Date())).pdf;
}

function actorOf(req: Request) {
  return { id: req.user!.id, email: req.user!.email };
}

// ── Reading ───────────────────────────────────────────────────────────────

const listQuery = z.object({
  status: z.enum(QUOTE_STATUSES).optional(),
  q: z.string().trim().max(120).optional(),
});

salesQuotesRouter.get(
  "/",
  READ,
  validate({ query: listQuery }),
  asyncHandler(async (req, res) => {
    const query = validatedQuery<z.infer<typeof listQuery>>(req);
    const conditions: SQL[] = [];
    if (query.status) conditions.push(eq(salesQuotes.status, query.status));
    if (query.q) {
      const term = `%${query.q}%`;
      conditions.push(
        or(
          ilike(salesQuotes.number, term),
          ilike(salesQuotes.requestReference, term),
          ilike(salesQuotes.customerName, term),
          ilike(salesQuotes.company, term),
          ilike(salesQuotes.customerEmail, term),
        )!,
      );
    }
    res.json({ quotes: await loadQuotes(conditions.length ? and(...conditions) : undefined) });
  }),
);

/** The company block the printed Angebot carries. */
salesQuotesRouter.get(
  "/company",
  READ,
  asyncHandler(async (_req, res) => {
    res.json({ company: await companyDetails() });
  }),
);

salesQuotesRouter.get(
  "/:id",
  READ,
  validate({ params: idParams }),
  asyncHandler(async (req, res) => {
    res.json({ quote: await loadQuote(validatedParams<IdParams>(req).id) });
  }),
);

// ── Creating ──────────────────────────────────────────────────────────────

const blankToNull = (value: unknown) => (typeof value === "string" && value.trim() === "" ? null : value);
const text = (max: number) => z.preprocess(blankToNull, z.string().trim().max(max).nullable().optional());
const day = z.preprocess(blankToNull, calendarDay.nullable().optional());
const clock = z.preprocess(blankToNull, z.string().regex(/^\d{2}:\d{2}$/, "Expected HH:MM.").nullable().optional());
const BOOKING_MAX_CHARS = 256_000;
const booking = z
  .record(z.string(), z.unknown())
  .refine((value) => JSON.stringify(value).length <= BOOKING_MAX_CHARS, "The booking details are too large.")
  .nullable()
  .optional();

const quoteLine = z.object({
  description: z.string().trim().max(500).default(""),
  qty: z.coerce.number().min(0).max(1_000_000),
  // Negative for a discount line ("Nachlass"); the total is checked before sending.
  unitNet: z.coerce.number().min(-10_000_000).max(10_000_000),
  service: z.preprocess(blankToNull, z.string().trim().max(60).nullable().optional()),
});

const fields = {
  customerType: z.enum(["private", "business"]).optional(),
  customerName: z.string().trim().max(160).optional(),
  /** The halves of `customerName`; when sent, the whole name is made from them. */
  customerFirstName: z.string().trim().max(80).optional(),
  customerLastName: z.string().trim().max(80).optional(),
  customerEmail: text(254),
  customerPhone: text(40),
  company: text(160),
  address: text(300),
  service: text(60),
  needs: text(4000),
  booking,
  visitDate: day,
  visitTime: clock,
  visitBy: text(120),
  visitNote: text(500),
  lines: z.array(quoteLine).max(100).optional(),
  vatRate: z.coerce.number().min(0).max(100).optional(),
  validUntil: day,
};

const createBody = z
  .object({
    /** A website message to make the quote from; its sender's details are copied. */
    leadId: z.string().uuid().optional(),
    source: z.enum(QUOTE_SOURCES).optional(),
    ...fields,
  })
  .strict();

salesQuotesRouter.post(
  "/",
  WRITE,
  validate({ body: createBody }),
  asyncHandler(async (req, res) => {
    const body = req.body as z.infer<typeof createBody>;

    let fromLead: Partial<typeof salesQuotes.$inferInsert> = {};
    if (body.leadId) {
      const [lead] = await db.select().from(leads).where(eq(leads.id, body.leadId)).limit(1);
      if (!lead) throw AppError.notFound("Message");

      // One quote per message: pressing "Create quote" twice opens the first.
      const [existing] = await db
        .select({ id: salesQuotes.id })
        .from(salesQuotes)
        .where(eq(salesQuotes.leadId, lead.id))
        .limit(1);
      if (existing) {
        res.json({ quote: await loadQuote(existing.id), existing: true });
        return;
      }

      const data = lead.data ?? {};
      fromLead = {
        source: "website",
        leadId: lead.id,
        // The business form asks for a company and no person; the lead's name
        // is then the company itself, which the quote keeps as the company.
        customerName: lead.company && lead.name === lead.company ? "" : lead.name,
        ...(lead.company && lead.name === lead.company
          ? {}
          : (() => {
              const name = nameParts({ first: lead.firstName, last: lead.lastName, full: lead.name });
              return { customerFirstName: name.first, customerLastName: name.last };
            })()),
        customerType: lead.company?.trim() ? "business" : "private",
        customerEmail: lead.email,
        customerPhone: lead.phone,
        company: lead.company,
        address: data.address ?? data.area ?? null,
        needs: lead.message,
        service: guessService(`${data.topic ?? ""} ${data.service ?? ""} ${lead.message ?? ""}`),
      };
    }

    const vatRate = body.vatRate !== undefined ? body.vatRate.toFixed(2) : await defaultVatRate();

    const created = await db.transaction(async (tx) => {
      const [row] = await tx
        .insert(salesQuotes)
        .values({
          number: await nextQuoteNumber(tx),
          status: "request",
          source: body.source ?? "team",
          customerName: "",
          service: "moving",
          visitTime: "10:00",
          validUntil: businessDay(30),
          ...fromLead,
          ...definedFields(body),
          vatRate,
          createdBy: req.user!.id,
        })
        .returning();

      await recordAudit(
        {
          actor: actorOf(req),
          action: "sales_quote.created",
          entityType: "sales_quote",
          entityId: row!.id,
          entityLabel: row!.number,
          changes: { number: row!.number, source: row!.source, leadId: row!.leadId },
          ipAddress: req.ip,
          requestId: req.requestId,
        },
        tx,
      );
      return row!;
    });

    // Turning a message into a quote is a way of reading it.
    if (created.leadId) {
      await db
        .update(leads)
        .set({ status: "read", readAt: new Date(), updatedAt: new Date() })
        .where(and(eq(leads.id, created.leadId), eq(leads.status, "new")));
    }

    res.status(201).json({ quote: await loadQuote(created.id) });
  }),
);

/** The editable fields a body actually carries, in the row's own shape. */
function definedFields(body: Partial<Record<keyof typeof fields, unknown>>) {
  const patch: Partial<typeof salesQuotes.$inferInsert> = {};
  for (const key of Object.keys(fields) as (keyof typeof fields)[]) {
    const value = body[key];
    if (value === undefined) continue;
    if (key === "vatRate") patch.vatRate = (value as number).toFixed(2);
    else if (key === "customerName") patch.customerName = (value as string) ?? "";
    else (patch as Record<string, unknown>)[key] = value;
  }
  if (body.customerFirstName !== undefined || body.customerLastName !== undefined) {
    patch.customerName = joinName(patch.customerFirstName, patch.customerLastName);
  }
  return patch;
}

// ── Editing ───────────────────────────────────────────────────────────────

const patchBody = z.object({ source: z.enum(QUOTE_SOURCES).optional(), ...fields }).strict();

salesQuotesRouter.patch(
  "/:id",
  WRITE,
  validate({ params: idParams, body: patchBody }),
  asyncHandler(async (req, res) => {
    const { id } = validatedParams<IdParams>(req);
    const body = req.body as z.infer<typeof patchBody>;
    const patch = definedFields(body);
    if (body.source) patch.source = body.source;
    if (Object.keys(patch).length === 0) throw AppError.badRequest("Nothing to change.");

    await db.transaction(async (tx) => {
      const [before] = await tx.select().from(salesQuotes).where(eq(salesQuotes.id, id)).for("update");
      if (!before) throw AppError.notFound("Quote");
      // A visit is booked once it has a day: the office setting one, or
      // naming who goes to the day the customer asked for (a website request
      // arrives with that day already, so the date alone never changed).
      if (before.status === "request" && (patch.visitDate || (patch.visitBy && before.visitDate && patch.visitDate !== null))) patch.status = "visit";
      if (patch.visitDate === null && before.status === "visit") patch.status = "request";
      // The persisted document determines the policy, never an incoming line.
      if (patch.lines) patch.lines = priceQuoteLines(patch.lines, legacyQuoteVat(before.lines, before.status));
      await tx.update(salesQuotes).set({ ...patch, updatedAt: new Date() }).where(eq(salesQuotes.id, id));
      const changes = diffFields(before, patch);
      if (changes.booking) changes.booking = { from: before.booking ? "details" : null, to: patch.booking ? "details" : null };
      await recordAudit({
        actor: actorOf(req),
        action: "sales_quote.updated",
        entityType: "sales_quote",
        entityId: id,
        entityLabel: before.number,
        changes,
        ipAddress: req.ip,
        requestId: req.requestId,
      }, tx);
    });

    res.json({ quote: await loadQuote(id) });
  }),
);

/** Moves a quote along, refusing a step its current status does not allow. */
async function transition(
  req: Request,
  id: string,
  from: readonly string[],
  to: (typeof QUOTE_STATUSES)[number],
  extra: Partial<typeof salesQuotes.$inferInsert> = {},
) {
  const before = await rowFor(id);
  if (!from.includes(before.status)) {
    throw AppError.conflict("INVALID_STATE_TRANSITION", `A quote in "${before.status}" cannot move to "${to}".`);
  }

  await db
    .update(salesQuotes)
    .set({ ...extra, status: to, updatedAt: new Date() })
    .where(eq(salesQuotes.id, id));

  await recordAudit({
    actor: actorOf(req),
    action: `sales_quote.${to}`,
    entityType: "sales_quote",
    entityId: id,
    entityLabel: before.number,
    changes: { status: { from: before.status, to } },
    ipAddress: req.ip,
    requestId: req.requestId,
  });

  return loadQuote(id);
}

const visitBody = z
  .object({ visitDate: day, visitTime: clock, visitBy: text(120), visitNote: text(500) })
  .strict();

/** Books the site visit: request → visit. */
salesQuotesRouter.post(
  "/:id/visit",
  WRITE,
  validate({ params: idParams, body: visitBody }),
  asyncHandler(async (req, res) => {
    const { id } = validatedParams<IdParams>(req);
    const body = req.body as z.infer<typeof visitBody>;
    const before = await rowFor(id);

    const visit = definedFields(body);
    if (!(visit.visitDate ?? before.visitDate)) {
      throw AppError.unprocessable("Choose a date for the visit first.", { field: "visitDate" });
    }

    res.json({ quote: await transition(req, id, ["request"], "visit", visit) });
  }),
);

/**
 * Sends the quote to the customer and marks it sent.
 *
 * The email is the point of the step, so it is sent with `send` and a failure
 * fails the request: the quote stays unsent rather than claiming to be out.
 */
salesQuotesRouter.post(
  "/:id/send",
  WRITE,
  validate({ params: idParams }),
  asyncHandler(async (req, res) => {
    const { id } = validatedParams<IdParams>(req);
    // One send at a time per offer: a double click mails it once.
    await singleFlight(`offer-send:${id}`, async () => {
      const loaded = await rowFor(id);

      if (!["request", "visit", "sent"].includes(loaded.status)) {
        throw AppError.conflict("INVALID_STATE_TRANSITION", `A quote in "${loaded.status}" cannot be sent.`);
      }
      // A line added and never filled in (no text, no price) is not part of the offer:
      // it would reach the customer as "—: 0,00 €". A price without a text is a mistake.
      const blank = (line: (typeof loaded.lines)[number]) => !line.description.trim() && Number(line.unitNet) === 0;
      if (loaded.lines.some((line) => !line.description.trim() && Number(line.unitNet) !== 0)) {
        throw AppError.unprocessable("Every priced line needs a description.", { field: "lines" });
      }
      const kept = loaded.lines.some(blank) ? loaded.lines.filter((line) => !blank(line)) : loaded.lines;
      const stamp = loaded.status !== "sent" && kept.some((line) => !("vatRounding" in line));
      const quote = { ...loaded, lines: stamp ? priceQuoteLines(kept, false) : kept };
      if (quote.lines !== loaded.lines) {
        await db.update(salesQuotes).set({ lines: quote.lines, updatedAt: new Date() }).where(eq(salesQuotes.id, id));
      }
      if (quote.lines.length === 0) {
        throw AppError.unprocessable("Add at least one line before sending.", { field: "lines" });
      }
      const email = quote.customerEmail?.trim() ?? "";
      if (!z.string().email().safeParse(email).success) {
        throw AppError.unprocessable("Add the customer's email first.", { field: "customerEmail" });
      }

      const totals = quoteTotals(quote.lines, quote.vatRate, quote.status);
      if (totals.gross < 0) throw AppError.unprocessable("The quote total cannot be negative.", { field: "lines" });

      // An offer typed in by the office for someone who already has an account
      // belongs in that account (Meine Buchungen), where it can be accepted, not
      // only in the email. The mail goes to the same address either way. Only an
      // account that proved the address: anyone can register with someone else's.
      if (!quote.customerUserId) {
        const [account] = await db
          .select({ id: users.id })
          .from(users)
          .where(and(sql`lower(${users.email}) = ${email.toLowerCase()}`, eq(users.role, "customer"), isNotNull(users.emailVerifiedAt)))
          .limit(1);
        if (account) {
          await db.update(salesQuotes).set({ customerUserId: account.id }).where(eq(salesQuotes.id, id));
          quote.customerUserId = account.id;
        }
      }

      const locale = await quoteLocale(db, quote);
      const { pdf, company, groupOf } = await salesQuotePdf(quote, locale, new Date());

      await mailer.send({
        template: "sales-quote",
        to: email,
        locale,
        attachments: [{ filename: pdf.filename, content: pdf.data, contentType: "application/pdf" }],
        payload: {
          number: quote.number,
          name: greetingName(quote.customerFirstName, quote.customerName) || undefined,
          sender: company.name,
          lines: quote.lines.map((line) => ({ description: line.description, qty: line.qty, unitNet: line.unitNet, group: groupOf(line.service) })),
          netAmount: totals.net.toFixed(2),
          vatRate: quote.vatRate,
          vatAmount: totals.vatAmount.toFixed(2),
          totalGross: totals.gross.toFixed(2),
          validUntil: quote.validUntil ?? undefined,
          url: `${env.WEB_ORIGIN}/${locale}/kontakt`,
          // A customer with an account accepts there (Meine Buchungen).
          ...(quote.customerUserId ? { accountUrl: `${env.WEB_ORIGIN}/${locale}/konto/auftraege` } : {}),
        },
      });

      res.json({ quote: await transition(req, id, ["request", "visit", "sent"], "sent", { sentAt: new Date() }) });
    });
  }),
);

/**
 * The customer said yes: the quote becomes a confirmed order, in the same
 * transaction as the status change, so there is never an accepted quote
 * without its booking or a booking from a quote still open. A quote that
 * already made an order (accepted, reopened, accepted again) keeps that one.
 */
/**
 * When the job is done, given as the quote is accepted. Optional, so a date
 * still being agreed does not block the acceptance; an order without one is
 * flagged on the orders list until the office sets it.
 */
const acceptBody = z
  .object({
    scheduledDate: calendarDay.optional(),
    scheduledTime: z.string().regex(/^\d{2}:\d{2}$/).optional(),
  })
  .strict()
  .prefault({});

salesQuotesRouter.post(
  "/:id/accept",
  WRITE,
  validate({ params: idParams, body: acceptBody }),
  asyncHandler(async (req, res) => {
    const { id } = validatedParams<IdParams>(req);
    const order = await acceptQuote(id, req.body as z.infer<typeof acceptBody>, { actor: actorOf(req), ipAddress: req.ip, requestId: req.requestId });
    res.json({ quote: await loadQuote(id), order });
  }),
);

/**
 * Turns a sent quote into a confirmed order. Used by the office (above) and
 * by the customer accepting in their account (requests routes).
 *
 * Without a job date, a quote for work on a set day (a clearance, a
 * cleaning) takes the day the customer asked for, if it is still ahead and
 * open: that is the date the website request carried. A renovation's date
 * is its inspection, not the work, so it stays for the office to set.
 */
export async function acceptQuote(
  id: string,
  when: { scheduledDate?: string | undefined; scheduledTime?: string | undefined },
  meta: { actor: { id: string; email: string }; ipAddress?: string | undefined; requestId?: string | undefined },
  guard?: (quote: typeof salesQuotes.$inferSelect) => void,
): Promise<{ id: string; reference: string }> {
  {
    if (when.scheduledTime && !when.scheduledDate) {
      throw AppError.unprocessable("Choose the day as well as the time.", { field: "scheduledDate" });
    }
    // Calendar days in the business time zone: just after midnight in Berlin, UTC is still on yesterday.
    if (when.scheduledDate && when.scheduledDate <= businessDay()) {
      throw AppError.unprocessable("The job date must be in the future.", { field: "scheduledDate" });
    }

    const [initial] = await db.select({ address: salesQuotes.address, orderId: salesQuotes.orderId, status: salesQuotes.status })
      .from(salesQuotes).where(eq(salesQuotes.id, id)).limit(1);
    const [zone] = initial?.status === "sent" && !initial.orderId
      ? await assertServedAddresses([initial.address?.trim() ?? ""])
      : [];

    const { order, offered } = await db.transaction(async (tx) => {
      const [quote] = await tx.select().from(salesQuotes).where(eq(salesQuotes.id, id)).for("update").limit(1);
      if (!quote) throw AppError.notFound("Quote");
      guard?.(quote);
      if (quote.status !== "sent") {
        throw AppError.conflict("INVALID_STATE_TRANSITION", `A quote in "${quote.status}" cannot be accepted.`);
      }

      let booked = quote.orderId
        ? (await tx.select({ id: orders.id, reference: orders.reference }).from(orders).where(eq(orders.id, quote.orderId)).limit(1))[0]
        : undefined;

      // The customer's own day for a job on a set day, when none was given. A
      // business request's date is the site visit, not the job: that day stays
      // for the office to agree, so the order is not booked onto the visit.
      const today = businessDay();
      const asked = !when.scheduledDate && quote.service !== "renovation" && quote.customerType !== "business" && quote.visitDate && quote.visitDate > today ? quote.visitDate : null;
      let date = when.scheduledDate ?? null;
      let time = when.scheduledTime ?? null;
      if (asked) {
        try {
          await assertDaysOpen(tx, [toCalendarDate(asked)]);
          date = asked;
          time = quote.visitTime ? String(quote.visitTime).slice(0, 5) : null;
        } catch {
          // A day that has closed since: left for the office to set.
        }
      }

      const creating = !booked;
      if (!booked) {
        if (quote.lines.length === 0) throw AppError.unprocessable("Add at least one line first.", { field: "lines" });
        if (!z.string().email().safeParse(quote.customerEmail?.trim() ?? "").success) {
          throw AppError.unprocessable("Add the customer's email first.", { field: "customerEmail" });
        }
        if (!zone || quote.address !== initial?.address) {
          throw AppError.conflict("CONFLICT", "The quote address changed. Review it and retry.");
        }
        // The customer accepting picks a day as the calendar allows; the office may set any open day.
        if (when.scheduledDate) await assertDaysOpen(tx, [toCalendarDate(when.scheduledDate)], { forCustomer: Boolean(guard) });
        const created = await createOrderFromQuote(tx, quote, await quoteLocale(tx, quote), zone);
        if (date) {
          await tx
            .update(orders)
            .set({ scheduledDate: date, scheduledTime: time ? `${time}:00` : null, updatedAt: new Date() })
            .where(eq(orders.id, created.id));
        }
        booked = { id: created.id, reference: created.reference };

        // The customer's photos go with the job, where the office and the team look.
        const photos = await tx
          .select({ name: salesQuoteFiles.name, contentType: salesQuoteFiles.contentType, bytes: salesQuoteFiles.bytes, data: salesQuoteFiles.data, uploadedBy: salesQuoteFiles.uploadedBy })
          .from(salesQuoteFiles)
          .where(and(eq(salesQuoteFiles.quoteId, quote.id), eq(salesQuoteFiles.kind, "photo")));
        if (photos.length > 0) {
          await tx.insert(schema.orderFiles).values(photos.map((photo) => ({ orderId: created.id, ...photo, uploaderName: "Kunde" })));
        }

        await recordAudit(
          {
            actor: meta.actor,
            action: "order.created",
            entityType: "order",
            entityId: created.id,
            entityLabel: created.reference,
            changes: {
              reference: created.reference,
              fromQuote: quote.number,
              // Routed by the address's service area, as a website booking is.
              zones: created.zone ? [created.zone] : [],
              team: created.team,
              teamId: created.teamId,
            },
            ipAddress: meta.ipAddress,
            requestId: meta.requestId,
          },
          tx,
        );
      }

      const now = new Date();
      await tx
        .update(salesQuotes)
        .set({ status: "accepted", acceptedAt: now, declinedAt: null, orderId: booked.id, updatedAt: now })
        .where(eq(salesQuotes.id, id));

      await recordAudit(
        {
          actor: meta.actor,
          action: "sales_quote.accepted",
          entityType: "sales_quote",
          entityId: id,
          entityLabel: quote.number,
          changes: { status: { from: quote.status, to: "accepted" }, orderId: booked.id },
          ipAddress: meta.ipAddress,
          requestId: meta.requestId,
        },
        tx,
      );

      return { order: booked, offered: creating && !!zone?.teamId };
    });

    // After the commit, like every customer email: the booking is confirmed
    // whether or not the "Booking confirmed" message goes out.
    void sendForTrigger("booking_confirmed", order.id, { onlyOnce: true });
    if (offered) void notifyTeamOffer(order.id);

    return order;
  }
}

salesQuotesRouter.post(
  "/:id/decline",
  WRITE,
  validate({ params: idParams }),
  asyncHandler(async (req, res) => {
    const { id } = validatedParams<IdParams>(req);
    res.json({ quote: await transition(req, id, ["sent"], "declined", { declinedAt: new Date() }) });
  }),
);

/** Accepted or declined back to sent; an order already made stays linked. */
salesQuotesRouter.post(
  "/:id/reopen",
  WRITE,
  validate({ params: idParams }),
  asyncHandler(async (req, res) => {
    const { id } = validatedParams<IdParams>(req);
    res.json({
      quote: await transition(req, id, ["accepted", "declined"], "sent", { acceptedAt: null, declinedAt: null }),
    });
  }),
);

const QUOTE_FILE_MAX_BYTES = 10 * 1024 * 1024;

const fileQuery = z.object({ kind: z.enum(["company", "attachment"]) });
const fileParams = z.object({ id: z.string().uuid(), fileId: z.string().uuid() });
type FileParams = z.infer<typeof fileParams>;

const parseQuoteFile = multer({
  storage: multer.memoryStorage(),
  defParamCharset: "utf8",
  limits: { fileSize: QUOTE_FILE_MAX_BYTES, files: 1, fields: 0, parts: 1 },
}).single("file");

const receiveQuoteFile: RequestHandler = (req, res, next) => {
  parseQuoteFile(req, res, (error: unknown) => {
    if (!error) return next();
    if (error instanceof multer.MulterError && error.code === "LIMIT_FILE_SIZE") {
      return next(new AppError("PAYLOAD_TOO_LARGE", 413, "FILE_TOO_LARGE"));
    }
    next(AppError.badRequest("The file could not be read."));
  });
};

salesQuotesRouter.post(
  "/:id/files",
  WRITE,
  uploadRateLimit,
  validate({ params: idParams, query: fileQuery }),
  receiveQuoteFile,
  asyncHandler(async (req, res) => {
    const { id } = validatedParams<IdParams>(req);
    const { kind } = validatedQuery<z.infer<typeof fileQuery>>(req);
    const file = req.file;
    if (!file || file.size === 0) throw AppError.badRequest("Choose a file.");
    const format = detectOfficeFile(file.buffer, file.originalname, kind === "company" ? ["pdf"] : PDF_AND_EXCEL);
    if (!format) {
      throw AppError.unprocessable(kind === "company" ? "Only PDF files can be added." : "Only PDF and Excel files can be added.", { field: "file" });
    }
    const quote = await rowFor(id);
    const name = officeFileName(file.originalname, format);

    await db.transaction(async (tx) => {
      if (kind === "company") {
        await tx.delete(salesQuoteFiles).where(and(eq(salesQuoteFiles.quoteId, id), eq(salesQuoteFiles.kind, "company")));
      }
      await tx.insert(salesQuoteFiles).values({
        quoteId: id,
        kind,
        name,
        contentType: format.contentType,
        bytes: file.size,
        data: file.buffer,
        uploadedBy: req.user!.id,
      });
      await recordAudit(
        {
          actor: actorOf(req),
          action: "sales_quote.file_added",
          entityType: "sales_quote",
          entityId: id,
          entityLabel: quote.number,
          changes: { kind, file: name },
          ipAddress: req.ip,
          requestId: req.requestId,
        },
        tx,
      );
    });

    res.status(201).json({ quote: await loadQuote(id) });
  }),
);

salesQuotesRouter.get(
  "/:id/files/:fileId",
  READ,
  validate({ params: fileParams }),
  asyncHandler(async (req, res) => {
    const { id, fileId } = validatedParams<FileParams>(req);
    const [file] = await db
      .select()
      .from(salesQuoteFiles)
      .where(and(eq(salesQuoteFiles.id, fileId), eq(salesQuoteFiles.quoteId, id)))
      .limit(1);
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

salesQuotesRouter.delete(
  "/:id/files/:fileId",
  WRITE,
  validate({ params: fileParams }),
  asyncHandler(async (req, res) => {
    const { id, fileId } = validatedParams<FileParams>(req);
    const quote = await rowFor(id);

    await db.transaction(async (tx) => {
      const [removed] = await tx
        .delete(salesQuoteFiles)
        .where(and(eq(salesQuoteFiles.id, fileId), eq(salesQuoteFiles.quoteId, id)))
        .returning({ name: salesQuoteFiles.name, kind: salesQuoteFiles.kind });
      if (!removed) throw AppError.notFound("File");
      await recordAudit(
        {
          actor: actorOf(req),
          action: "sales_quote.file_removed",
          entityType: "sales_quote",
          entityId: id,
          entityLabel: quote.number,
          changes: { kind: removed.kind, file: removed.name },
          ipAddress: req.ip,
          requestId: req.requestId,
        },
        tx,
      );
    });

    res.json({ quote: await loadQuote(id) });
  }),
);

salesQuotesRouter.delete(
  "/:id",
  WRITE,
  validate({ params: idParams }),
  asyncHandler(async (req, res) => {
    const { id } = validatedParams<IdParams>(req);
    const before = await rowFor(id);

    await db.delete(salesQuotes).where(eq(salesQuotes.id, id));

    await recordAudit({
      actor: actorOf(req),
      action: "sales_quote.deleted",
      entityType: "sales_quote",
      entityId: id,
      entityLabel: before.number,
      changes: { number: before.number, status: before.status },
      ipAddress: req.ip,
      requestId: req.requestId,
    });

    res.status(204).end();
  }),
);

