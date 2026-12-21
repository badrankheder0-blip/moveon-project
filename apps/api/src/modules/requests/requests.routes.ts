import { confirmDeadline, formatCalendarDate, type Locale, SERVICE_LABELS } from "@mon/core";
import { randomInt } from "node:crypto";
import { salesQuotePdfById } from "../sales-quotes/sales-quotes.routes.js";

import { env } from "@mon/config";
import { db, schema } from "@mon/db";
import { and, count, desc, eq, inArray } from "drizzle-orm";
import { Router } from "express";
import { z } from "zod";

import { AppError } from "../../lib/errors.js";
import { confirmWithinHours } from "../orders/orders.service.js";
import { assertBookingAccountType } from "../../lib/booking-account.js";
import { fillProfileFromBooking } from "../../lib/profile-from-booking.js";
import { logger } from "../../lib/logger.js";
import { mailer } from "../../lib/mailer.js";
import { asyncHandler } from "../../middleware/error-handler.js";
import { assertPhotoRoom, customerPhoto, issuePhotoKey, photoKeyFits, receiveCustomerPhoto } from "../../lib/customer-photos.js";
import { requestRateLimit, uploadRateLimit } from "../../middleware/rate-limit.js";
import { optionalAuth, requireAuth } from "../../middleware/require-auth.js";
import { validate, validatedParams } from "../../middleware/validate.js";
import { recordAudit } from "../audit/audit.service.js";
import { assertNotPublicHoliday } from "../availability/availability.service.js";
import { acceptQuote } from "../sales-quotes/sales-quotes.routes.js";
import { businessDay, defaultVatRate, guessService, nextQuoteNumber, quoteTotals } from "../sales-quotes/sales-quotes.service.js";
import { assertServedAddresses } from "../zones/zones.service.js";
import { nameParts } from "../../lib/names.js";
import { calendarDay } from "../../lib/schemas.js";

/**
 * Requests the team prices by hand.
 *
 * The booking planner books what the pricing engine can price — a move, a
 * cleaning by floor area — as orders. What it collects with no engine behind
 * it arrives here: a renovation is assessed on a site visit, a business
 * customer gets a visit and a tailored quote, counted junk removal is
 * "confirmed by the team", and a custom service the office added under
 * Dashboard → Services is always priced by the team.
 *
 * Nothing is priced. Each request is kept as a quote request in
 * Dashboard → Quotes & visits (status "request", source "website"), mailed to
 * the office address the dashboard edits (`contact.email`), and confirmed to
 * the customer.
 */
export const requestsRouter: Router = Router();

const day = calendarDay;

const BUILTIN_JOBS = ["moving", "renovation", "cleaning", "disposal", "visit"] as const;
type BuiltinJob = (typeof BUILTIN_JOBS)[number];
const isBuiltinJob = (service: string): service is BuiltinJob => (BUILTIN_JOBS as readonly string[]).includes(service);

const requestBody = z.object({
  customerType: z.enum(["private", "business"]),
  company: z.string().trim().max(160).optional(),
  contactName: z.string().trim().min(2).max(120),
  /** The halves of `contactName`, as the planner asks for them. */
  contactFirstName: z.string().trim().min(1).max(60).optional(),
  contactLastName: z.string().trim().min(1).max(60).optional(),
  contactEmail: z.string().trim().toLowerCase().email(),
  contactPhone: z.string().trim().min(5).max(40),
  locale: z.enum(["de", "en", "ar", "tr"]).default("de"),
  jobs: z
    .array(
      z.object({
        /** A built-in job, or the key of a custom service (Dashboard → Services). */
        service: z.string().regex(/^[a-z0-9][a-z0-9-]{1,39}$/),
        address: z.string().trim().min(3).max(300),
        date: day.optional(),
        /** The arrival window as the customer saw it, e.g. "10:00–12:00". */
        window: z.string().trim().max(20).optional(),
        /** What the customer asked for, already summarised by the planner (answers included). */
        summary: z.string().trim().max(3000).default(""),
        /** A business visit: the services it covers, as keys. */
        services: z.array(z.string().regex(/^[a-z0-9][a-z0-9-]{1,39}$/)).max(12).optional(),
        /** The address in its parts, as the planner's lookup found it. */
        place: z
          .object({
            streetName: z.string().trim().max(120).optional(),
            houseNumber: z.string().trim().max(20).optional(),
            postcode: z.string().trim().max(12).optional(),
            city: z.string().trim().max(120).optional(),
            lat: z.number().min(-90).max(90).optional(),
            lng: z.number().min(-180).max(180).optional(),
          })
          .optional(),
        /** Floor, lift, parking and notes at the place, as the planner asks them. */
        access: z
          .object({
            floor: z.number().int().min(-1).max(10).nullable(),
            lift: z.boolean().default(false),
            fit: z.enum(["", "all", "small", "unsure"]).default(""),
            parking: z.enum(["", "driveway", "streetClose", "streetMedium", "lotClose", "lotMedium", "lotFar"]).default(""),
            notes: z.string().trim().max(600).default(""),
          })
          .optional(),
      }),
    )
    .min(1)
    .max(12),
  notes: z.string().trim().max(4000).optional(),
}).superRefine((body, ctx) => {
  if (body.customerType !== "business") return;
  const contact = nameParts({ first: body.contactFirstName, last: body.contactLastName, full: body.contactName });
  if (!contact.first) ctx.addIssue({ code: "custom", path: ["contactFirstName"], message: "Enter the first name of the company contact." });
  if (!contact.last) ctx.addIssue({ code: "custom", path: ["contactLastName"], message: "Enter the last name of the company contact." });
});

type RequestBody = z.infer<typeof requestBody>;

/** German, for the office. The customer's copy uses the same lines. */
const SERVICE_NAME: Record<BuiltinJob, string> = {
  moving: SERVICE_LABELS.moving.de,
  renovation: `${SERVICE_LABELS.renovation.de} (Besichtigung)`,
  cleaning: SERVICE_LABELS.cleaning.de,
  disposal: SERVICE_LABELS.disposal.de,
  visit: "Besichtigung (Geschäftskunde)",
};

function servicesOfBooking(booking: unknown, fallback: string | null): string[] {
  const stored = (booking ?? {}) as { services?: Record<string, boolean>; customServices?: string[] };
  const keys = [
    ...Object.entries(stored.services ?? {}).filter(([, on]) => on).map(([key]) => key),
    ...(Array.isArray(stored.customServices) ? stored.customServices : []),
  ];
  return keys.length ? keys : fallback ? [fallback] : [];
}

/** Website requests belong to the signed-in account, regardless of the contact email. */
requestsRouter.get(
  "/mine",
  requireAuth,
  asyncHandler(async (req, res) => {
    const { salesQuotes, orders } = schema;
    const userId = req.user!.id;
    const rows = await db.select({
      id: salesQuotes.id,
      requestReference: salesQuotes.requestReference,
      number: salesQuotes.number,
      status: salesQuotes.status,
      service: salesQuotes.service,
      booking: salesQuotes.booking,
      validUntil: salesQuotes.validUntil,
      company: salesQuotes.company,
      visitDate: salesQuotes.visitDate,
      withdrawnAt: salesQuotes.withdrawnAt,
      createdAt: salesQuotes.createdAt,
      orderId: orders.id,
      lines: salesQuotes.lines,
      vatRate: salesQuotes.vatRate,
    })
      .from(salesQuotes)
      .leftJoin(orders, and(eq(orders.id, salesQuotes.orderId), eq(orders.userId, userId)))
      .where(eq(salesQuotes.customerUserId, userId))
      .orderBy(desc(salesQuotes.createdAt))
      .limit(100);

    res.json({
      items: rows.map(({ requestReference, lines, vatRate, booking, ...quote }) => ({
        ...quote,
        // Every service the request covers; a business visit can name several.
        services: servicesOfBooking(booking, quote.service),
        reference: requestReference ?? quote.number,
        totalGross: ["sent", "accepted"].includes(quote.status) && lines.length > 0
          ? quoteTotals(lines, vatRate, quote.status).gross.toFixed(2)
          : null,
      })),
    });
  }),
);

/**
 * The customer answers a quote the office sent, in their account: accepting
 * makes it a confirmed booking (as when the office records the yes), and
 * declining closes it. Only their own quote, only while it is sent and still
 * valid. Before, the only way to say yes was to reply to the email.
 */
const quoteParam = z.object({ id: z.string().uuid() });

/**
 * The offer as a PDF, for the customer it was sent to: the same document the
 * email carried, so the positions can be read in the account before accepting.
 */
requestsRouter.get(
  "/mine/:id/offer.pdf",
  requireAuth,
  validate({ params: quoteParam }),
  asyncHandler(async (req, res) => {
    const { id } = validatedParams<{ id: string }>(req);
    const [quote] = await db
      .select({ owner: schema.salesQuotes.customerUserId, status: schema.salesQuotes.status })
      .from(schema.salesQuotes)
      .where(eq(schema.salesQuotes.id, id))
      .limit(1);
    if (!quote || quote.owner !== req.user!.id || !["sent", "accepted", "declined"].includes(quote.status)) {
      throw AppError.notFound("Offer");
    }
    const pdf = await salesQuotePdfById(id);
    res.set("Cache-Control", "private, no-store").attachment(pdf.filename).send(pdf.data);
  }),
);

function ownSentQuote(userId: string) {
  return (quote: typeof schema.salesQuotes.$inferSelect) => {
    if (quote.customerUserId !== userId) throw AppError.notFound("Quote");
    if (quote.status !== "sent") throw AppError.conflict("INVALID_STATE_TRANSITION", "This offer can no longer be answered.");
    const today = businessDay();
    if (quote.validUntil && quote.validUntil < today) throw AppError.unprocessable("This offer has expired. Please ask us for a new one.");
  };
}

requestsRouter.post(
  "/mine/:id/accept",
  requireAuth,
  // The customer picks the day the work is done as they accept: the booking is
  // then complete, as one from the planner is, instead of waiting for a date.
  validate({ params: quoteParam, body: z.object({ date: day, time: z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/).optional() }) }),
  asyncHandler(async (req, res) => {
    const { id } = validatedParams<{ id: string }>(req);
    const { date, time } = req.body as { date: string; time?: string };
    assertNotPublicHoliday(date);
    const order = await acceptQuote(id, { scheduledDate: date, scheduledTime: time }, { actor: { id: req.user!.id, email: req.user!.email }, ipAddress: req.ip, requestId: req.requestId }, ownSentQuote(req.user!.id));
    res.json({ order });
  }),
);

/** The customer's photo for their own request: the office sees it on the quote. */
requestsRouter.post(
  "/mine/:id/photos",
  optionalAuth,
  uploadRateLimit,
  validate({ params: quoteParam }),
  receiveCustomerPhoto,
  asyncHandler(async (req, res) => {
    const { id } = validatedParams<{ id: string }>(req);
    const { salesQuotes, salesQuoteFiles } = schema;
    const [quote] = await db.select({ id: salesQuotes.id, number: salesQuotes.number, owner: salesQuotes.customerUserId, status: salesQuotes.status }).from(salesQuotes).where(eq(salesQuotes.id, id)).limit(1);
    // Its own customer, or whoever just sent it (the key that came back with it).
    const allowed = Boolean(quote) && ((req.user && quote!.owner === req.user.id) || (await photoKeyFits(id, req.get("x-photo-key") ?? undefined)));
    if (!quote || !allowed) throw AppError.notFound("Quote");
    if (quote.status === "declined") throw AppError.conflict("INVALID_STATE_TRANSITION", "This request is closed.");
    const photo = customerPhoto(req.file);
    await db.transaction(async (tx) => {
      // One upload at a time per request, so photos sent together keep to the limit.
      await tx.select({ id: salesQuotes.id }).from(salesQuotes).where(eq(salesQuotes.id, id)).for("update");
      const [{ value: existing } = { value: 0 }] = await tx
        .select({ value: count() })
        .from(salesQuoteFiles)
        .where(and(eq(salesQuoteFiles.quoteId, id), eq(salesQuoteFiles.kind, "photo")));
      assertPhotoRoom(existing);
      await tx.insert(salesQuoteFiles).values({ quoteId: id, kind: "photo", name: photo.name, contentType: photo.contentType, bytes: photo.bytes, data: photo.data, uploadedBy: req.user?.id ?? null });
      await recordAudit(
        { actor: req.user ? { id: req.user.id, email: req.user.email } : { name: "Kunde (Planer)" }, action: "sales_quote.file_added", entityType: "sales_quote", entityId: id, entityLabel: quote.number, changes: { kind: "photo", file: photo.name, by: "customer" }, ipAddress: req.ip, requestId: req.requestId },
        tx,
      );
    });
    res.status(201).json({ ok: true });
  }),
);

requestsRouter.post(
  "/mine/:id/decline",
  requireAuth,
  validate({ params: quoteParam }),
  asyncHandler(async (req, res) => {
    const { id } = validatedParams<{ id: string }>(req);
    const { salesQuotes } = schema;
    await db.transaction(async (tx) => {
      const [quote] = await tx.select().from(salesQuotes).where(eq(salesQuotes.id, id)).for("update").limit(1);
      if (!quote) throw AppError.notFound("Quote");
      ownSentQuote(req.user!.id)(quote);
      const now = new Date();
      await tx.update(salesQuotes).set({ status: "declined", declinedAt: now, updatedAt: now }).where(eq(salesQuotes.id, id));
      await recordAudit(
        {
          actor: { id: req.user!.id, email: req.user!.email },
          action: "sales_quote.declined",
          entityType: "sales_quote",
          entityId: id,
          entityLabel: quote.number,
          changes: { status: { from: "sent", to: "declined" }, by: "customer" },
          ipAddress: req.ip,
          requestId: req.requestId,
        },
        tx,
      );
    });
    res.status(204).end();
  }),
);

/**
 * The customer cancels their own request in their account, while the office
 * has not sent an offer yet (an offer they decline instead). The request
 * closes, a planned site visit leaves the calendar, and the office hears of
 * it: a message in the inbox and an email.
 */
const cancelBody = z.object({ reason: z.string().trim().max(500).optional() });

requestsRouter.post(
  "/mine/:id/cancel",
  requireAuth,
  validate({ params: quoteParam, body: cancelBody }),
  asyncHandler(async (req, res) => {
    const { id } = validatedParams<{ id: string }>(req);
    const reason = (req.body as z.infer<typeof cancelBody>).reason || null;
    const { salesQuotes, leads, siteSettings } = schema;
    const now = new Date();

    const quote = await db.transaction(async (tx) => {
      const [row] = await tx.select().from(salesQuotes).where(eq(salesQuotes.id, id)).for("update").limit(1);
      if (!row || row.customerUserId !== req.user!.id) throw AppError.notFound("Quote");
      if (row.status !== "request" && row.status !== "visit") {
        throw AppError.conflict("INVALID_STATE_TRANSITION", row.status === "sent" ? "This request already has an offer: decline the offer instead." : "This request is already closed.");
      }
      await tx.update(salesQuotes).set({ status: "declined", declinedAt: now, withdrawnAt: now, withdrawReason: reason, updatedAt: now }).where(eq(salesQuotes.id, id));
      await recordAudit(
        {
          actor: { id: req.user!.id, email: req.user!.email },
          action: "sales_quote.withdrawn",
          entityType: "sales_quote",
          entityId: id,
          entityLabel: row.number,
          changes: { status: { from: row.status, to: "declined" }, by: "customer", ...(reason ? { reason } : {}) },
          ipAddress: req.ip,
          requestId: req.requestId,
        },
        tx,
      );
      return row;
    });

    const reference = quote.requestReference ?? quote.number;
    const service = quote.service ? SERVICE_NAME[quote.service as BuiltinJob] ?? quote.service : "Anfrage";
    const lines = [
      `Anfrage: ${reference}`,
      ...(quote.number !== reference ? [`Angebot: ${quote.number}`] : []),
      `Leistung: ${service}`,
      ...(quote.visitDate ? [`Geplante Besichtigung: ${quote.visitDate.split("-").reverse().join(".")}${quote.visitTime ? ` ${quote.visitTime}` : ""} – entfällt`] : []),
    ];
    const message = [`Der Kunde hat die Anfrage ${reference} (${service}) in seinem Konto storniert.`, reason ? `Grund: ${reason}` : ""].filter(Boolean).join("\n");

    await db.insert(leads).values({
      kind: "request_cancelled",
      name: quote.customerName,
      firstName: quote.customerFirstName,
      lastName: quote.customerLastName,
      email: quote.customerEmail,
      phone: quote.customerPhone,
      company: quote.company,
      message,
      data: { quoteId: quote.id, number: quote.number, reference, service, ...(quote.visitDate ? { visitDate: quote.visitDate } : {}) },
      locale: quote.locale ?? "de",
    });

    const [office] = await db.select({ value: siteSettings.value }).from(siteSettings).where(eq(siteSettings.key, "contact.email")).limit(1);
    if (office?.value.trim()) {
      await mailer.trySend({
        template: "website-lead",
        to: office.value.trim(),
        locale: "de",
        payload: {
          kindLabel: "Anfrage vom Kunden storniert",
          name: quote.customerName,
          ...(quote.customerEmail ? { email: quote.customerEmail } : {}),
          ...(quote.customerPhone ? { phone: quote.customerPhone } : {}),
          ...(quote.company ? { company: quote.company } : {}),
          message,
          lines,
          locale: quote.locale ?? "de",
          inboxUrl: `${env.WEB_ORIGIN}/de/admin/posteingang`,
        },
      });
    }

    res.status(204).end();
  }),
);

/**
 * The German names of the custom services a request names, from the
 * published catalogue. A key that is not a shown custom service is refused:
 * the office would get a request for something it no longer offers.
 */
async function customServiceNames(keys: string[]): Promise<Map<string, string>> {
  const names = new Map<string, string>();
  if (keys.length === 0) return names;

  const rows = await db
    .select({ key: schema.services.key, name: schema.services.name, isActive: schema.services.isActive, isBuiltin: schema.services.isBuiltin })
    .from(schema.services)
    .where(inArray(schema.services.key, keys));

  for (const row of rows) {
    if (!row.isActive || row.isBuiltin) continue;
    const name = row.name.de?.trim() || row.name.en?.trim() || Object.values(row.name).find((text) => text?.trim()) || row.key;
    names.set(row.key, name);
  }

  const unknown = keys.filter((key) => !names.has(key));
  if (unknown.length) throw AppError.unprocessable("This service is not offered any more.", { services: unknown });
  return names;
}

requestsRouter.post(
  "/",
  optionalAuth,
  requestRateLimit,
  validate({ body: requestBody }),
  asyncHandler(async (req, res) => {
    const body = req.body as RequestBody;
    const customer = req.user?.role === "customer" ? req.user : undefined;
    if (body.customerType === "business" && !customer) throw AppError.unauthenticated("Sign in with a company account.");
    if (customer) assertBookingAccountType(customer.customerType, body.customerType);
    for (const job of body.jobs) {
      if (job.date) assertNotPublicHoliday(job.date);
    }

    // Every address must lie in a service area, as for a booking: a request
    // from somewhere no team serves is refused (OUTSIDE_SERVICE_AREA) and
    // nothing is filed.
    await assertServedAddresses([...new Set(body.jobs.map((job) => job.address))]);

    const [office] = await db
      .select({ value: schema.siteSettings.value })
      .from(schema.siteSettings)
      .where(eq(schema.siteSettings.key, "contact.email"))
      .limit(1);

    const officeEmail = office?.value.trim();

    if (!officeEmail) {
      // Accepting a request nobody will ever read is worse than refusing it.
      logger.error("Service request refused: no contact.email in site settings");
      throw new AppError(
        "SERVICE_UNAVAILABLE",
        503,
        "Requests cannot be received right now. Please call or email us.",
      );
    }

    const reference = `ANF-${new Date().getFullYear()}-${String(randomInt(10000, 100000))}`;

    const custom = await customServiceNames([...new Set(body.jobs.map((job) => job.service).filter((service) => !isBuiltinJob(service)))]);
    const serviceName = (service: string) => (isBuiltinJob(service) ? SERVICE_NAME[service] : `${custom.get(service) ?? service} (Anfrage)`);

    // The day as the reader writes it ("22.12.2026"), not the ISO form the planner sends.
    const dayFor = (date: string | undefined, lang: string) =>
      date && /^\d{4}-\d{2}-\d{2}$/.test(date)
        ? formatCalendarDate(date, (["de", "en", "ar", "tr"].includes(lang) ? lang : "de") as Locale, { day: "2-digit", month: "2-digit", year: "numeric" })
        : date ?? "";
    const jobsFor = (lang: string) =>
      body.jobs.map((job) =>
        [
          serviceName(job.service),
          job.address,
          [dayFor(job.date ?? undefined, lang), job.window].filter(Boolean).join(" "),
          job.summary,
        ]
          .filter(Boolean)
          .join(" — "),
      );
    const jobs = jobsFor("de");

    // For the dashboard: one job per block, each answer on its own line.
    const jobBlocks = body.jobs.map((job) =>
      [
        [serviceName(job.service), job.address, [dayFor(job.date ?? undefined, "de"), job.window].filter(Boolean).join(" ")].filter(Boolean).join(" — "),
        ...job.summary
          .split(" · ")
          .map((part) => part.trim())
          .filter(Boolean)
          .map((part) => `  – ${part}`),
      ].join("\n"),
    );

    const contact = nameParts({ first: body.contactFirstName, last: body.contactLastName, full: body.contactName });
    const quotes = await storeAsQuoteRequests(body, reference, jobBlocks, customer ?? null);
    const quote = { number: quotes.map((row) => row.number).join(", ") };

    const payload = {
      reference,
      name: contact.full,
      firstName: contact.first,
      lastName: contact.last,
      email: body.contactEmail,
      phone: body.contactPhone,
      company: body.company || undefined,
      customerType: body.customerType,
      jobs,
      // The note once: a planner note already inside a job's summary is not repeated.
      notes: body.notes && !jobs.some((line) => line.includes(body.notes!.trim())) ? body.notes : undefined,
      customerLocale: body.locale,
      // By when the office answers (Settings → Company); in both emails.
      confirmBy: confirmDeadline(new Date(), await confirmWithinHours()).toISOString(),
    };

    // The request is already kept in Quotes & visits, so a failed office copy
    // is logged rather than failing the call — a retry would file it twice.
    const mailed = await mailer.trySend({
      template: "service-request",
      to: officeEmail,
      payload: { ...payload, audience: "team" },
      locale: "de",
    });
    if (!mailed) logger.warn({ reference, quote: quote.number }, "Service request stored, but the office copy could not be mailed");

    // The confirmation is a courtesy; the request has already arrived.
    await mailer.trySend({
      template: "service-request",
      to: body.contactEmail,
      payload: { ...payload, jobs: jobsFor(body.locale), audience: "customer" },
      locale: body.locale,
    });

    await fillProfileFromBooking(req.user?.role === "customer" ? req.user.id : null, {
      address: body.jobs[0]?.address,
      phone: body.contactPhone,
      company: body.company,
    });

    logger.info({ reference, quote: quote.number, userId: req.user?.id, jobs: body.jobs.length }, "Service request received");

    // The quotes' ids, so the planner can add the customer's photos to them.
    res.status(201).json({ reference, quotes: quotes.map((row) => ({ id: row.id, number: row.number })), photoKey: await issuePhotoKey(quotes.map((row) => row.id)) });
  }),
);

/**
 * Files the request in Dashboard → Quotes & visits: one quote request per
 * job, each with its own address, service and preferred date, all under the
 * customer's one reference (ANF-…).
 *
 * It used to be one quote for the whole request, carrying the first job's
 * address, service and date: a renovation in Düsseldorf and a clearance in
 * Hagen became one renovation quote at the Düsseldorf address, and the
 * clearance's address and day lived only in the notes — the order it was
 * accepted into went to the wrong place on the wrong day.
 */
async function storeAsQuoteRequests(
  body: RequestBody,
  reference: string,
  jobLines: string[],
  actor: { id: string; email: string } | null,
) {
  const vatRate = await defaultVatRate();
  const count = body.jobs.length;

  return db.transaction(async (tx) => {
    const rows: { id: string; number: string }[] = [];
    for (const [index, job] of body.jobs.entries()) {
      // A business visit names its services in the summary ("Leistungen: Umzug, …").
      // The planner lists a visit's services in the order chosen; the first is the main one.
      const service = job.service === "visit" ? (job.services?.[0] ?? visitService(job.summary)) : job.service;
      // Every service a business visit covers, not only the first: the office prices them all.
      // A visit covers what the planner listed; an older planner only wrote it into the summary.
      const covered = job.service === "visit" ? (job.services?.length ? [...new Set(job.services)] : visitServices(job.summary)) : [service];
      const visitTime = job.window?.match(/^(\d{2}:\d{2})/)?.[1] ?? null;
      const needs = [
        `Buchungsplaner · Anfrage ${reference}${count > 1 ? ` (Leistung ${index + 1} von ${count})` : ""}${body.customerType === "business" ? " · Geschäftskunde" : ""}`,
        `• ${jobLines[index] ?? ""}`,
        // The other jobs of the same request, so the office sees the whole picture.
        ...(count > 1 ? ["", "Weitere Leistungen dieser Anfrage:", ...jobLines.filter((_, other) => other !== index).map((line) => `• ${line.split("\n")[0]}`)] : []),
        // The customer's note, unless the job lines above already carry it.
        body.notes && !jobLines.some((line) => line.includes(body.notes!.trim())) ? `\n${body.notes}` : "",
      ]
        .filter((line, at) => line !== "" || at > 1)
        .join("\n")
        .slice(0, 8000);
      rows.push(await storeOne(tx, { body, reference, actor, service, needs, address: job.address, visitDate: job.date ?? null, visitTime, vatRate, booking: bookingOf(job, service, covered) }));
    }
    return rows;
  });
}

/**
 * The main service of a business visit: the first the customer listed
 * ("Leistungen: Umzug, Reinigung" → moving). Guessing from the whole text
 * picked whichever word the guess checks first (cleaning before moving).
 */
function visitService(summary: string): string {
  const listed = summary.match(/Leistungen:\s*([^·\n]+)/)?.[1] ?? "";
  const first = listed.split(",")[0]?.trim().toLowerCase() ?? "";
  const known: Record<string, string> = { umzug: "moving", renovierung: "renovation", reinigung: "cleaning", "entrümpelung": "disposal" };
  return known[first] ?? guessService(first || summary);
}

/** All services a business visit lists ("Leistungen: Umzug, Reinigung" → moving, cleaning). */
function visitServices(summary: string): string[] {
  const listed = summary.match(/Leistungen:\s*([^·\n]+)/)?.[1] ?? "";
  const known: Record<string, string> = { umzug: "moving", renovierung: "renovation", reinigung: "cleaning", "entrümpelung": "disposal" };
  const keys = listed.split(",").map((name) => known[name.trim().toLowerCase()]).filter((key): key is string => Boolean(key));
  return keys.length ? [...new Set(keys)] : [visitService(summary)];
}

const BUILTIN_SERVICES = ["moving", "renovation", "cleaning", "disposal"];

/**
 * "Oedenburgstraße 28, 58135 Hagen" in its parts, for a request whose planner
 * sent the address as one line only. Null when it does not read as a German
 * street address; the office then fills the fields in.
 */
export function addressParts(text: string): { streetName: string; houseNumber: string; postcode: string; city: string } | null {
  const match = text.trim().match(/^(.+?)\s+(\d+\s*[a-zA-Z]?(?:\s*[-/]\s*\d+\s*[a-zA-Z]?)?)\s*,\s*(\d{5})\s+(.+?)(?:,\s*(?:Deutschland|Germany))?$/);
  if (!match) return null;
  return { streetName: match[1]!.trim(), houseNumber: match[2]!.replace(/\s+/g, ""), postcode: match[3]!, city: match[4]!.trim() };
}

/**
 * What the dashboard's quote page reads (Quotes & visits → Addresses): the
 * service and its place in parts with floor, lift, parking and notes, in the
 * planner's own shape, so the office sees what the customer entered instead
 * of one line typed by hand.
 */
function bookingOf(job: RequestBody["jobs"][number], service: string, covered: string[] = [service]): Record<string, unknown> {
  const key = service === "moving" ? "from" : "service";
  const parts = job.place?.streetName || job.place?.postcode ? job.place : addressParts(job.address);
  const line1 = [parts?.streetName, parts?.houseNumber].filter(Boolean).join(" ");
  const line2 = [parts?.postcode, parts?.city].filter(Boolean).join(" ");
  return {
    services: Object.fromEntries(covered.filter((key) => BUILTIN_SERVICES.includes(key)).map((key) => [key, true])),
    customServices: covered.filter((key) => !BUILTIN_SERVICES.includes(key)),
    addresses: {
      [key]: {
        text: job.address,
        ...(parts ? { line1, line2, streetName: parts.streetName ?? "", houseNumber: parts.houseNumber ?? "", postcode: parts.postcode ?? "", city: parts.city ?? "" } : {}),
        ...(job.place?.lat !== undefined && job.place?.lng !== undefined ? { lat: job.place.lat, lng: job.place.lng } : {}),
        // Geocoded and checked against the service areas before the request was filed.
        served: true,
        manual: false,
      },
    },
    ...(job.access ? { access: { [key]: job.access } } : {}),
  };
}

async function storeOne(
  tx: Parameters<Parameters<typeof db.transaction>[0]>[0],
  input: {
    body: RequestBody;
    reference: string;
    actor: { id: string; email: string } | null;
    service: string;
    needs: string;
    address: string;
    visitDate: string | null;
    visitTime: string | null;
    vatRate: string;
    booking: Record<string, unknown>;
  },
) {
  const { body, reference, actor, service, needs, vatRate } = input;
  {
    const [row] = await tx
      .insert(schema.salesQuotes)
      .values({
        number: await nextQuoteNumber(tx),
        status: "request",
        source: "website",
        // The quote and the booking it becomes are mailed in this language.
        locale: body.locale,
        requestReference: reference,
        customerUserId: actor?.id ?? null,
        ...(() => {
          const name = nameParts({ first: body.contactFirstName, last: body.contactLastName, full: body.contactName });
          return { customerName: name.full, customerFirstName: name.first, customerLastName: name.last };
        })(),
        customerType: body.customerType,
        customerEmail: body.contactEmail,
        customerPhone: body.contactPhone,
        company: body.company || null,
        address: input.address,
        booking: input.booking,
        service,
        needs,
        visitDate: input.visitDate,
        visitTime: input.visitTime,
        // The customer's wish for the visit ("please call first"), where the visit is planned.
        ...(input.visitDate && input.body.notes?.trim() ? { visitNote: input.body.notes.trim().slice(0, 500) } : {}),
        vatRate,
        validUntil: businessDay(30),
      })
      .returning({ id: schema.salesQuotes.id, number: schema.salesQuotes.number });

    await recordAudit(
      {
        actor: actor ?? { isSystem: true },
        action: "sales_quote.created",
        entityType: "sales_quote",
        entityId: row!.id,
        entityLabel: row!.number,
        changes: { number: row!.number, source: "website", request: reference, service },
      },
      tx,
    );

    return row!;
  }
}
