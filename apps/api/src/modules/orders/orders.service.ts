import { env } from "@mon/config";
import {
  addDays,
  bookingCancellationTerms,
  DEFAULT_CANCELLATION_POLICY,
  DEFAULT_CONFIRM_WITHIN_HOURS,
  type CancellationPolicy,
  quotedCrewSize,
  requiresSecondDay,
  toCalendarDate,
  toInstant,
  type CalendarDate,
} from "@mon/core";
import { db, schema, type Tx } from "@mon/db";
import { and, asc, desc, eq, gte, ilike, inArray, lte, or, sql, type SQL } from "drizzle-orm";

import { AppError } from "../../lib/errors.js";
import { assertBookingAccountType } from "../../lib/booking-account.js";
import { setTeamOffer } from "../crew/team-offers.js";
import { recordAudit, type AuditActor } from "../audit/audit.service.js";
import { assertDaysOpen } from "../availability/availability.service.js";
import { businessToday } from "../invoices/invoices.service.js";
import { claimDiscountUse } from "../discounts/discounts.service.js";
import {
  consumeQuote,
  loadUsableQuote,
} from "../quotes/quotes.service.js";
import { assertServedAddresses } from "../zones/zones.service.js";
import { bundleForOrder } from "./order-bundles.js";
import { orderCompany } from "./company.js";
import { assertTransition, type OrderStatus } from "./orders.state-machine.js";

const { orders, quotes, teams } = schema;

import { nameParts } from "../../lib/names.js";

/** The whole contact name and its two halves, from what the form sent. */
function contactNameColumns(input: { contactName: string; contactFirstName?: string | undefined; contactLastName?: string | undefined }) {
  const name = nameParts({ first: input.contactFirstName, last: input.contactLastName, full: input.contactName });
  return { contactName: name.full, contactFirstName: name.first, contactLastName: name.last };
}

/**
 * Order booking and lifecycle.
 *
 * Before anything is written, every address of the job — pickup and
 * destination — must lie in one of the service areas (Dashboard → Service
 * zones, the same table the website's postcode checker and the live map
 * read). An address outside every area is refused with
 * `OUTSIDE_SERVICE_AREA` and nothing is saved.
 *
 * The booking itself is one transaction that:
 *   1. locks and validates the quote,
 *   2. locks the requested day(s) and checks they are still open,
 *   3. writes the order using the quote's stored price, assigned to the team
 *      responsible for the pickup address's area,
 *   4. consumes the quote and increments any discount use,
 *   5. records the audit entry.
 *
 * All of it commits together or none of it does.
 */

export interface CreateOrderInput {
  quoteId: string;
  contactName: string;
  contactFirstName?: string | undefined;
  contactLastName?: string | undefined;
  contactEmail: string;
  contactPhone: string;
  scheduledDate: string;
  scheduledTime: string;
  notes?: string | undefined;
  locale?: string | undefined;
  /** Custom booking questions, `extra.<step>.<question id>` → answer. */
  answers?: Record<string, string> | undefined;
  /** Booked together with other services (see order-bundles.ts). */
  bundleId?: string | undefined;
  /** Who the invoice goes to (see createOrderSchema). */
  billing?: { payer: "self" | "other"; name: string; email?: string | undefined; phone?: string | undefined; address: string } | undefined;
}

/** The booking's custom answers in the column's shape, or null when there are none. */
function answersOf(answers: Record<string, string> | undefined): Record<string, { value: string }> | null {
  const entries = Object.entries(answers ?? {}).filter(([, value]) => value.trim() !== "");
  return entries.length ? Object.fromEntries(entries.map(([key, value]) => [key, { value: value.trim() }])) : null;
}

export interface RequestContext {
  actor: AuditActor;
  ipAddress?: string | undefined;
  requestId?: string | undefined;
}

export async function createOrder(
  input: CreateOrderInput,
  userId: string,
  context: RequestContext,
) {
  const scheduledDate = toCalendarDate(input.scheduledDate);

  // The service-area check runs before the transaction: it may have to ask
  // the geocoder, and no lock should be held while an outside service answers.
  // The addresses come from the stored quote — the same row the transaction
  // re-reads — never from the request. A missing quote is left for
  // `loadUsableQuote` to refuse with its own error.
  const [stored] = await db.select({ input: quotes.input }).from(quotes).where(eq(quotes.id, input.quoteId)).limit(1);
  const addresses = stored
    ? [stored.input.originAddress, stored.input.destinationAddress].filter((address): address is string => Boolean(address?.trim()))
    : [];
  const zones = await assertServedAddresses(addresses);
  // The pickup decides: an order goes to the team responsible for the area it
  // starts in (see the zones' `teamId`), and to no other team.
  const pickupZone = zones[0] ?? null;

  return db.transaction(async (tx) => {
    const quote = await loadUsableQuote(tx, input.quoteId, userId);
    const [account] = await tx
      .select({ customerType: schema.users.customerType })
      .from(schema.users)
      .where(eq(schema.users.id, userId))
      .for("share")
      .limit(1);
    if (!account) throw AppError.unauthenticated();
    assertBookingAccountType(account.customerType, quote.customerType);
    const quoteInput = quote.input;

    // Guards against the quote having changed between the check and the lock.
    // Quotes are never edited, so this only fires on a programming error.
    if (quoteInput.originAddress !== addresses[0]) {
      throw AppError.conflict("CONFLICT", "The quote changed while booking. Please try again.");
    }

    const estimatedHours = quote.estimatedHours ? Number.parseFloat(quote.estimatedHours) : 0;

    // A job longer than a working day occupies the next day too.
    const needsSecondDay = requiresSecondDay(estimatedHours);
    const secondDate: CalendarDate | null = needsSecondDay ? addDays(scheduledDate, 1) : null;

    const daysToReserve = secondDate ? [scheduledDate, secondDate] : [scheduledDate];

    // There is no daily limit; this only refuses a day that is shut (Sunday,
    // a public holiday, or closed by the office after the customer opened the
    // calendar), as 409 SLOT_TAKEN with the reason.
    await assertDaysOpen(tx, daysToReserve, { forCustomer: true });

    // The area's team, if it has one and it is still active.
    const [team] = pickupZone?.teamId
      ? await tx
          .select({ id: teams.id, name: teams.name })
          .from(teams)
          .where(and(eq(teams.id, pickupZone.teamId), eq(teams.isActive, true)))
          .limit(1)
      : [];

    assertLeadTimeRespected(scheduledDate, input.scheduledTime);

    // The code is checked again and its use taken here, with the booking: the
    // quote may be hours old, made before signing in, or typed in lower case.
    const discountCode = quoteInput.discountCode
      ? await claimDiscountUse(tx, quoteInput.discountCode, input.contactEmail)
      : null;

    const bundleId = input.bundleId ? await bundleForOrder(tx, input.bundleId, userId) : null;
    const reference = await nextReference(tx);
    // Every booking waits for the office: it is confirmed on the order page,
    // which is when the customer gets the confirmation with its PDF and the
    // deposit to pay. Until then they have the email that it arrived.

    const [created] = await tx
      .insert(orders)
      .values({
        reference,
        userId,
        quoteId: quote.id,
        status: "quoted",
        confirmedAt: null,
        serviceType: quote.serviceType,
        customerType: quote.customerType,

        ...contactNameColumns(input),
        contactEmail: input.contactEmail.trim().toLowerCase(),
        contactPhone: input.contactPhone.trim(),

        originAddress: quoteInput.originAddress,
        destinationAddress: quoteInput.destinationAddress ?? null,
        originFloor: quoteInput.originFloor,
        destinationFloor: quoteInput.destinationFloor,
        originHasElevator: quoteInput.originHasElevator,
        destinationHasElevator: quoteInput.destinationHasElevator,
        distanceKm: quote.distanceKm,

        calculationMethod: quoteInput.calculationMethod,
        areaSqm: quoteInput.areaSqm ?? null,
        selectedItems: quoteInput.selectedItems ?? null,
        // The planner sends the second van beside extras. Keep the request without changing the agreed price.
        extraServices: quoteInput.serviceType === "moving" ? { ...quoteInput.extras, secondVan: quoteInput.secondVan } : quoteInput.extras,

        scheduledDate,
        scheduledTime: input.scheduledTime,
        scheduledSecondDate: secondDate,
        // Kept at 1: there is no daily limit any more, so nothing counts it.
        capacityUnits: 1,
        crewSize: quotedCrewSize(quote.breakdown.lines) ?? quoteInput.crewSize,
        teamId: team?.id ?? null,
        estimatedHours: quote.estimatedHours,

        // Money comes from the quote row, never from the request body.
        netAmount: quote.netAmount,
        vatRate: quote.vatRate,
        vatAmount: quote.vatAmount,
        totalGross: quote.totalGross,
        depositAmount: quote.depositAmount,
        discountCode,
        priceBreakdown: quote.breakdown,

        notes: input.notes?.trim() ?? null,
        locale: input.locale ?? "de",
        // Empty answers carry nothing; the order page lists the question as unanswered.
        answers: answersOf(input.answers),
        bundleId,
        billing: input.billing
          ? { payer: input.billing.payer, name: input.billing.name, address: input.billing.address, ...(input.billing.email ? { email: input.billing.email } : {}), ...(input.billing.phone ? { phone: input.billing.phone } : {}) }
          : null,
      })
      .returning();

    if (!created) {
      throw AppError.internal("Order could not be created.");
    }

    await consumeQuote(tx, quote.id, userId);
    if (team) await setTeamOffer(tx, created.id, team, pickupZone?.name ?? null);


    await recordAudit(
      {
        actor: context.actor,
        action: "order.created",
        entityType: "order",
        entityId: created.id,
        entityLabel: created.reference,
        changes: {
          reference: created.reference,
          totalGross: created.totalGross,
          scheduledDate,
          // Where it was routed, and why: the areas of the addresses (once
          // each: a move within one area names it once) and the team the
          // pickup's area handed it to.
          zones: [...new Set(zones.map((zone) => zone.name))],
          team: team?.name ?? null,
          teamId: team?.id ?? null,
        },
        ipAddress: context.ipAddress,
        requestId: context.requestId,
      },
      tx,
    );

    return created;
  });
}

/**
 * Changes an order's status through the state machine.
 *
 * Returns both the updated row and the events the real-time layer should
 * publish — emitted by the caller *after* the transaction commits, so no
 * client is ever told about a change the database rolled back.
 */
export async function changeStatus(
  orderId: string,
  nextStatus: OrderStatus,
  context: RequestContext & {
    reason?: string | undefined;
    customerCancellation?: { acceptedFee?: string | undefined };
    /** Staff cancelling for the customer: the fee to charge, or "policy" for the terms. */
    staffFee?: string | undefined;
    /** Completing: the day the work was actually done, when not on its booked day. */
    completedOn?: string | undefined;
  },
) {
  return db.transaction(async (tx) => {
    const [order] = await tx
      .select()
      .from(orders)
      .where(eq(orders.id, orderId))
      .for("update")
      .limit(1);

    if (!order) {
      throw AppError.notFound("Order");
    }

    assertTransition(order.status, nextStatus);

    const now = new Date();
    const patch: Partial<typeof orders.$inferInsert> = {
      status: nextStatus,
      updatedAt: now,
    };

    if (nextStatus === "confirmed") patch.confirmedAt = now;
    if (nextStatus === "completed") {
      patch.completedAt = now;
      // The service date becomes the invoice's Leistungsdatum, so it must be a
      // day the work really happened: never in the future. Finishing before
      // the booked day asks for the real day, which then becomes the order's date.
      const today = businessToday();
      const doneOn = context.completedOn;
      const first = order.scheduledDate;
      const second = order.scheduledSecondDate && first && order.scheduledSecondDate > first ? order.scheduledSecondDate : null;
      const lastDay = second ?? first;
      if (doneOn && doneOn > today) {
        throw AppError.unprocessable("The day the work was done cannot be in the future.", { field: "completedOn" });
      }
      if (!doneOn && lastDay && lastDay > today) {
        throw AppError.conflict("COMPLETED_BEFORE_SERVICE_DAY", "The booked day is still ahead: give the day the work was actually done.", {
          scheduledDate: lastDay,
          today,
        });
      }
      if (doneOn && doneOn !== lastDay) {
        if (!first || doneOn <= first) {
          // Done on (or before) the first booked day: one day, that day.
          patch.scheduledDate = doneOn;
          if (order.scheduledSecondDate) patch.scheduledSecondDate = null;
        } else if (second) {
          // A two-day job that ended on another day than booked.
          patch.scheduledSecondDate = doneOn;
        } else {
          patch.scheduledDate = doneOn;
        }
      }
    }

    if (nextStatus === "cancelled") {
      const policy = await cancellationPolicy(tx);
      const fee = context.customerCancellation
        ? customerCancellationFee(order, now, policy)
        : staffCancellationFee(order, now, policy, context.staffFee);
      if (context.customerCancellation && (context.customerCancellation.acceptedFee ?? "0.00") !== fee) {
        throw AppError.conflict("CANCELLATION_FEE_CHANGED", "Confirm the current cancellation fee before cancelling.", { fee });
      }
      patch.cancelledAt = now;
      patch.cancellationReason = context.reason ?? null;
      patch.cancellationFee = fee;
    }

    const [updated] = await tx
      .update(orders)
      .set(patch)
      .where(eq(orders.id, orderId))
      .returning();

    await recordAudit(
      {
        actor: context.actor,
        action: "order.status_changed",
        entityType: "order",
        entityId: orderId,
        entityLabel: order.reference,
        changes: {
          status: { from: order.status, to: nextStatus },
          ...(nextStatus === "cancelled" ? { cancellationFee: { from: order.cancellationFee, to: updated!.cancellationFee } } : {}),
          ...(patch.scheduledDate ? { scheduledDate: { from: order.scheduledDate, to: patch.scheduledDate } } : {}),
          ...(patch.scheduledSecondDate !== undefined ? { scheduledSecondDate: { from: order.scheduledSecondDate, to: patch.scheduledSecondDate } } : {}),
        },
        ipAddress: context.ipAddress,
        requestId: context.requestId,
      },
      tx,
    );

    return updated!;
  });
}

export interface ListOrdersOptions {
  status?: OrderStatus | undefined;
  search?: string | undefined;
  /** Restricts to one customer's own orders. */
  userId?: string | undefined;
  limit: number;
  cursor?: string | undefined;
  sort?: "newest" | "oldest" | undefined;
  /**
   * The dashboard's view: adds the columns the orders table shows (phone,
   * company, team, vehicle, discount, when the quote went out) and the count
   * behind each status tab. Never set for a customer.
   */
  staff?: boolean | undefined;
  /**
   * A day range, inclusive, by the booking date ("created": the day the order
   * came in, in the business's time zone) or the execution date ("scheduled":
   * either of the job's days).
   */
  dateField?: "created" | "scheduled" | undefined;
  from?: string | undefined;
  to?: string | undefined;
  /** Leave out the status-tab counts (the export reads many pages and needs them once at most). */
  withoutCounts?: boolean | undefined;
}

/** A `%term%` pattern with the LIKE wildcards in the term itself escaped. */
function likeTerm(search: string): string {
  return `%${search.replace(/[\\%_]/g, (ch) => `\\${ch}`)}%`;
}

/** Letters folded to their plain form for name search (same length on both sides, as translate() needs). */
const FOLD_FROM = "äöüáàâãéèêëíìîïóòôõúùûçğışñłśźżćńøå";
const FOLD_TO = "aouaaaaeeeeiiiioooouuucgisnlszzcnoa";

/**
 * Paginated order list.
 *
 * The legacy admin panel ran `select("*")` with no limit and filtered in the
 * browser, so the whole orders table was downloaded on every page load.
 */
export async function listOrders(options: ListOrdersOptions) {
  const conditions: SQL[] = [];

  if (options.status) conditions.push(eq(orders.status, options.status));
  if (options.userId) conditions.push(eq(orders.userId, options.userId));

  if (options.from || options.to) {
    const from = options.from ?? "0001-01-01";
    const to = options.to ?? "9999-12-31";
    if (options.dateField === "scheduled") {
      conditions.push(
        or(
          and(gte(orders.scheduledDate, from), lte(orders.scheduledDate, to)),
          and(gte(orders.scheduledSecondDate, from), lte(orders.scheduledSecondDate, to)),
        )!,
      );
    } else {
      // The calendar day the order came in where the business is, so an
      // order placed at 00:30 in Köln counts for that day, not the one before.
      const createdDay = sql`(${orders.createdAt} at time zone ${env.BUSINESS_TIMEZONE})::date`;
      conditions.push(sql`${createdDay} between ${from}::date and ${to}::date`);
    }
  }

  if (options.search) {
    const term = likeTerm(options.search);
    conditions.push(
      or(
        ilike(orders.reference, term),
        ilike(orders.contactName, term),
        // "celik" finds Çelik and "muller" Müller: staff type names without the accents.
        sql`translate(lower(${orders.contactName}), ${FOLD_FROM}, ${FOLD_TO}) like translate(lower(${term}), ${FOLD_FROM}, ${FOLD_TO})`,
        ilike(orders.contactEmail, term),
        // Staff search the way the prototype does: phone and company too.
        ...(options.staff
          ? [ilike(orders.contactPhone, term), sql`${orderCompany} ilike ${term}`]
          : []),
      )!,
    );
  }

  const oldestFirst = options.sort === "oldest";

  // Keyset pagination: stable under inserts, unlike OFFSET.
  if (options.cursor) {
    // Bound as a string with an explicit cast. A raw sql`` template has no
    // column to take an encoder from, and the driver refuses a Date there —
    // which made every request for a second page answer 500.
    const cursor = sql`${new Date(options.cursor).toISOString()}::timestamptz`;

    // The cursor is an ISO string, so it carries milliseconds while the column
    // carries microseconds. Walking forwards, the last row served is a few
    // microseconds *after* its own cursor and would come back as the first row
    // of the next page; truncating the column to the cursor's precision keeps
    // it out.
    conditions.push(
      oldestFirst
        ? sql`date_trunc('milliseconds', ${orders.createdAt}) > ${cursor}`
        : sql`${orders.createdAt} < ${cursor}`,
    );
  }

  const rows = await db
    .select({
      id: orders.id,
      reference: orders.reference,
      status: orders.status,
      serviceType: orders.serviceType,
      contactName: orders.contactName,
      contactEmail: orders.contactEmail,
      scheduledDate: orders.scheduledDate,
      scheduledSecondDate: orders.scheduledSecondDate,
      totalGross: orders.totalGross,
      paidAmount: orders.paidAmount,
      depositAmount: orders.depositAmount,
      originAddress: orders.originAddress,
      destinationAddress: orders.destinationAddress,
      cancellationFee: orders.cancellationFee,
      createdAt: orders.createdAt,
    })
    .from(orders)
    .where(conditions.length > 0 ? and(...conditions) : undefined)
    .orderBy(oldestFirst ? asc(orders.createdAt) : desc(orders.createdAt))
    // One extra row tells us whether another page exists.
    .limit(options.limit + 1);

  const hasMore = rows.length > options.limit;
  const items = hasMore ? rows.slice(0, options.limit) : rows;
  const nextCursor = hasMore ? items.at(-1)?.createdAt.toISOString() : undefined;

  if (!options.staff) {
    return { items, nextCursor };
  }

  const [extras, counts] = await Promise.all([
    staffColumns(items.map((row) => row.id)),
    options.withoutCounts ? Promise.resolve(undefined) : statusCounts(),
  ]);

  return {
    items: items.map((row) => ({ ...row, ...extras.get(row.id) })),
    nextCursor,
    ...(counts ? { counts } : {}),
  };
}

/** The most rows one export carries; far above a year of bookings. */
export const EXPORT_MAX_ROWS = 10_000;

/**
 * Every order behind the dashboard's current filters (status, date range,
 * search), for the Excel and PDF downloads. Read here rather than page by page
 * in the browser so the export is one request the server can log.
 */
export async function exportOrders(options: Omit<ListOrdersOptions, "limit" | "cursor" | "staff" | "userId" | "withoutCounts">) {
  const rows: Awaited<ReturnType<typeof listOrders>>["items"] = [];
  let cursor: string | undefined;

  do {
    const page = await listOrders({ ...options, staff: true, withoutCounts: true, limit: 100, cursor });
    rows.push(...page.items);
    cursor = page.nextCursor;
  } while (cursor && rows.length < EXPORT_MAX_ROWS);

  return { items: rows.slice(0, EXPORT_MAX_ROWS), truncated: Boolean(cursor) };
}

/**
 * How many orders each status tab holds. Over the whole table, as the
 * prototype counts its tabs, so a search narrows the rows but not the tabs.
 */
async function statusCounts() {
  const rows = await db
    .select({ status: orders.status, n: sql<number>`count(*)::int` })
    .from(orders)
    .groupBy(orders.status);

  const counts = { all: 0, quoted: 0, confirmed: 0, completed: 0, cancelled: 0 };
  for (const row of rows) {
    counts[row.status] = Number(row.n);
    counts.all += Number(row.n);
  }
  return counts;
}

/** The columns only the dashboard's table reads, for one page of orders. */
async function staffColumns(ids: string[]) {
  const out = new Map<string, Record<string, unknown>>();
  if (ids.length === 0) return out;

  const { teams, vehicles, auditLogs } = schema;

  const [rows, sent] = await Promise.all([
    db
      .select({
        id: orders.id,
        contactPhone: orders.contactPhone,
        customerType: orders.customerType,
        depositAmount: orders.depositAmount,
        scheduledTime: orders.scheduledTime,
        teamId: orders.teamId,
        vehicleId: orders.vehicleId,
        teamName: teams.name,
        teamArea: teams.area,
        vehicleName: vehicles.name,
        company: orderCompany,
        discountCode: orders.discountCode,
        // As in priceView, compare the line sum with both totals. Current
        // bookings and sales quotes store gross lines, older bookings can be net.
        discountGross: sql<string>`coalesce((
          select round(
            -sum((line->>'amount')::numeric) filter (where line->>'key' = 'line.discount_code')
            * case when abs(sum((line->>'amount')::numeric) - ${orders.totalGross})
                     <= abs(sum((line->>'amount')::numeric) - ${orders.netAmount})
                   then 1 else 1 + ${orders.vatRate} / 100 end,
            2
          )
          from jsonb_array_elements(${orders.priceBreakdown}->'lines') as line
        ), 0.00)::text`,
      })
      .from(orders)
      .leftJoin(teams, eq(teams.id, orders.teamId))
      .leftJoin(vehicles, eq(vehicles.id, orders.vehicleId))
      .where(inArray(orders.id, ids)),
    db
      .select({ id: auditLogs.entityId, at: sql<string>`max(${auditLogs.createdAt})` })
      .from(auditLogs)
      .where(and(eq(auditLogs.entityType, "order"), eq(auditLogs.action, "order.quote_sent"), inArray(auditLogs.entityId, ids)))
      .groupBy(auditLogs.entityId),
  ]);

  const sentAt = new Map(sent.map((row) => [row.id, row.at]));

  for (const row of rows) {
    out.set(row.id, {
      ...row,
      quoteSentAt: sentAt.get(row.id) ? new Date(sentAt.get(row.id)!).toISOString() : null,
    });
  }

  return out;
}

export async function getOrderById(orderId: string) {
  const [order] = await db
    .select()
    .from(orders)
    .where(eq(orders.id, orderId))
    .limit(1);

  if (!order) {
    throw AppError.notFound("Order");
  }

  return order;
}

// ── internals ───────────────────────────────────────────────────────────

/**
 * Serialises order numbering until the transaction ends. Two bookings for
 * different days took no common lock, read the same highest number and the
 * second failed on the unique index (409). Every path that numbers an order
 * (website booking, office offer) takes this lock first.
 */
export async function lockOrderNumbering(tx: Tx): Promise<void> {
  await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext('orders_reference'))`);
}

/**
 * Human-facing reference, e.g. "UP-2026-000142": the next number after the
 * highest one in use this year (also counting the year's rows, as before, so
 * no number goes backwards). A count alone repeats a number still in use once
 * any order has been deleted; the unique index on `reference` is the final
 * backstop.
 */
async function nextReference(tx: Tx): Promise<string> {
  const year = new Date().getUTCFullYear();
  await lockOrderNumbering(tx);

  const [row] = await tx
    .select({
      count: sql<number>`count(*)::int`,
      top: sql<number>`coalesce(max(nullif(regexp_replace(${orders.reference}, '^.*-', ''), '')::int), 0)`,
    })
    .from(orders)
    .where(sql`${orders.reference} like ${`UP-${year}-%`}`);

  const sequence = Math.max(Number(row?.count ?? 0), Number(row?.top ?? 0)) + 1;

  return `UP-${year}-${sequence.toString().padStart(6, "0")}`;
}

/** Refuses a booking that violates the minimum notice period. */
function assertLeadTimeRespected(date: CalendarDate, time: string): void {
  const startsAt = toInstant(date, time, env.BUSINESS_TIMEZONE);

  if (startsAt.getTime() <= Date.now()) {
    throw AppError.unprocessable("The requested date is in the past.");
  }
}

export async function previewCustomerCancellation(order: typeof orders.$inferSelect) {
  assertTransition(order.status, "cancelled");
  const policy = await cancellationPolicy();
  return { fee: customerCancellationFee(order, new Date(), policy), freeHours: policy.freeHours, policyFee: policy.fee };
}

/**
 * Hours the office promises to confirm a booking or request in (Settings →
 * Company, company.confirmWithinHours), else 48. Customers are given the
 * resulting deadline on the done screen, in the email and in their account;
 * the orders list marks bookings still waiting after it.
 */
export async function confirmWithinHours(reader: Pick<typeof db, "select"> = db): Promise<number> {
  const [row] = await reader
    .select({ value: schema.siteSettings.value })
    .from(schema.siteSettings)
    .where(eq(schema.siteSettings.key, "company.confirmWithinHours"))
    .limit(1);
  const hours = Number.parseInt(row?.value.trim() ?? "", 10);
  return Number.isFinite(hours) && hours >= 1 && hours <= 720 ? hours : DEFAULT_CONFIRM_WITHIN_HOURS;
}

/**
 * The office's cancellation terms, from Settings (company.cancellationFreeHours,
 * company.cancellationFee), else 48 hours and 50 €. They used to be fixed in
 * the code, so changing them meant a release.
 */
export async function cancellationPolicy(reader: Pick<typeof db, "select"> = db): Promise<CancellationPolicy> {
  const rows = await reader
    .select({ key: schema.siteSettings.key, value: schema.siteSettings.value })
    .from(schema.siteSettings)
    .where(inArray(schema.siteSettings.key, ["company.cancellationFreeHours", "company.cancellationFee"]));
  const value = (key: string) => rows.find((row) => row.key === key)?.value.trim() ?? "";
  const hours = Number.parseInt(value("company.cancellationFreeHours"), 10);
  const fee = Number.parseFloat(value("company.cancellationFee").replace(",", "."));
  return {
    freeHours: Number.isFinite(hours) && hours >= 0 && hours <= 24 * 60 ? hours : DEFAULT_CANCELLATION_POLICY.freeHours,
    fee: Number.isFinite(fee) && fee >= 0 && fee <= 100_000 ? fee.toFixed(2) : DEFAULT_CANCELLATION_POLICY.fee,
  };
}

function customerCancellationFee(order: typeof orders.$inferSelect, now: Date, policy: CancellationPolicy): string {
  const terms = bookingCancellationTerms(order.scheduledDate, order.scheduledTime, env.BUSINESS_TIMEZONE, now, policy);
  if (terms.started) {
    throw AppError.conflict("CANCELLATION_WINDOW_CLOSED", "The appointment has already started.");
  }
  return terms.fee;
}

/**
 * The fee when the office cancels: none unless they charge one, "policy" for
 * what the customer's own cancellation would cost now, or an amount, never
 * more than the order itself.
 */
function staffCancellationFee(order: typeof orders.$inferSelect, now: Date, policy: CancellationPolicy, asked: string | undefined): string {
  if (!asked) return "0.00";
  const fee = asked === "policy"
    ? bookingCancellationTerms(order.scheduledDate, order.scheduledTime, env.BUSINESS_TIMEZONE, now, policy).fee
    : Number.parseFloat(asked).toFixed(2);
  if (Number.parseFloat(fee) > Number.parseFloat(order.totalGross)) {
    throw AppError.unprocessable("The cancellation fee cannot be more than the order total.");
  }
  return fee;
}
