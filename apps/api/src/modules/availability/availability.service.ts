import { env } from "@mon/config";
import {
  addDays,
  classifyRange,
  compare,
  firstDayOfMonth,
  lastDayOfMonth,
  publicHolidaysBetween,
  toCalendarDate,
  weekday,
  type AvailabilityRules,
  type AvailabilitySnapshot,
  type CalendarDate,
  type DayAvailability,
} from "@mon/core";
import { db, schema } from "@mon/db";
import { and, between, eq, ne, sql } from "drizzle-orm";

import { AppError } from "../../lib/errors.js";

const { orders, blockedDays, capacityConfig } = schema;

/**
 * Availability: which days can be booked.
 *
 * There is no daily limit. m.on is a platform with many partner companies in
 * each city, so it never turns an order away because "the day is full" — a
 * day is open or it is shut. What shuts it:
 *
 *  - the closed weekday (Sunday),
 *  - a German public holiday as observed in NRW (computed per year in
 *    @mon/core, so every future year is covered without seeding anything),
 *  - a day the office closed in the admin calendar, with its reason.
 *
 * The split here is deliberate:
 *
 *  - `getMonthAvailability` is **advisory**. It answers "what should the
 *    calendar look like?" and may be stale the moment it is returned.
 *
 *  - `assertDaysOpen` is **authoritative**. It runs inside the booking
 *    transaction, under a per-day lock, and refuses a day the office closed
 *    after the customer opened the calendar.
 *
 * The `capacity_config.max_capacity_per_day` column and the `day_capacities`
 * table are no longer read; they are left in the database untouched rather
 * than dropped, so nothing is lost should the business ever want a limit back.
 */

export async function getRules(): Promise<AvailabilityRules> {
  const [config] = await db
    .select()
    .from(capacityConfig)
    .where(eq(capacityConfig.id, "default"))
    .limit(1);

  if (!config) {
    throw AppError.internal("Capacity configuration is missing. Run `pnpm seed`.");
  }

  return {
    closedWeekday: config.closedWeekday,
    bookingHorizonDays: config.bookingHorizonDays,
    minLeadTimeHours: config.minLeadTimeHours,
    timeZone: env.BUSINESS_TIMEZONE,
  };
}

/** The days closed in a range: blocked by the office, or a public holiday. */
async function loadSnapshot(from: CalendarDate, to: CalendarDate): Promise<AvailabilitySnapshot> {
  const blocked = await db.select().from(blockedDays).where(between(blockedDays.day, from, to));

  const closed = new Map<CalendarDate, { reason: string; isPublicHoliday: boolean }>(
    blocked.map((row) => [toCalendarDate(row.day), { reason: row.reason, isPublicHoliday: row.isPublicHoliday }]),
  );
  // Holidays come from the calendar itself, so a year nobody seeded is closed too.
  for (const [day, holiday] of publicHolidaysBetween(from, to)) {
    if (!closed.has(day)) closed.set(day, { reason: holiday.name, isPublicHoliday: true });
  }

  return { blockedDays: closed };
}

/** Calendar for one month, for rendering the date picker. */
export async function getMonthAvailability(year: number, month: number): Promise<DayAvailability[]> {
  const from = firstDayOfMonth(year, month);
  const to = lastDayOfMonth(year, month);

  const [rules, snapshot] = await Promise.all([getRules(), loadSnapshot(from, to)]);

  return classifyRange(from, to, rules, snapshot);
}

/**
 * Re-checks, inside the caller's transaction, that every day of a booking is
 * still open. Throws `409 SLOT_TAKEN` with the reason when one is shut.
 *
 * `pg_advisory_xact_lock` serialises a booking against the office closing the
 * same day at that moment, without locking the orders table: the lock is
 * keyed on the date and released when the transaction ends.
 */
export async function assertDaysOpen(
  tx: Parameters<Parameters<typeof db.transaction>[0]>[0],
  days: readonly CalendarDate[],
): Promise<void> {
  const rules = await getRules();

  // Lock in a stable order so two concurrent bookings for overlapping days
  // cannot deadlock by taking the same locks in opposite order.
  const ordered = [...new Set(days)].sort();

  for (const day of ordered) {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${day}))`);
  }

  for (const day of ordered) {
    const holiday = publicHolidaysBetween(day, day).get(day);
    if (weekday(day) === rules.closedWeekday || holiday) {
      throw AppError.conflict("SLOT_TAKEN", "That date is not available.", {
        day,
        reason: holiday ? holiday.name : "closed",
      });
    }

    // A day blocked after the customer opened the calendar must also fail.
    const [blocked] = await tx.select().from(blockedDays).where(eq(blockedDays.day, day)).limit(1);

    if (blocked) {
      throw AppError.conflict("SLOT_TAKEN", "That date is not available.", {
        day,
        reason: blocked.reason,
      });
    }
  }
}

/** Admin: close a day, with the reason the office gives (e.g. "Betriebsurlaub"). */
export async function setDayBlocked(
  day: CalendarDate,
  reason: string,
  createdBy: string,
): Promise<void> {
  await db
    .insert(blockedDays)
    .values({ day, reason, isPublicHoliday: false, createdBy })
    .onConflictDoUpdate({ target: blockedDays.day, set: { reason } });
}

/** One day as the admin calendar shows it. */
export interface AdminDay {
  date: CalendarDate;
  /** How many jobs fall on the day (cancelled orders left out; a second day counts too). For information only. */
  jobs: number;
  /** Closed in the admin calendar, with the reason given. */
  blocked: { reason: string } | null;
  /** The public holiday on this day, by its German name. */
  holiday: string | null;
  /** The closed weekday (Sunday). */
  closed: boolean;
}

/**
 * The admin calendar's view of a range: why a day is shut, if it is. Unlike
 * the customer's calendar it ignores lead time and the booking horizon: the
 * office plans past both.
 */
export async function getAdminRange(
  from: CalendarDate,
  to: CalendarDate,
): Promise<{ closedWeekday: number; days: AdminDay[] }> {
  const [rules, snapshot, manual, primary, secondary] = await Promise.all([
    getRules(),
    loadSnapshot(from, to),
    db
      .select({ day: blockedDays.day, reason: blockedDays.reason })
      .from(blockedDays)
      .where(and(between(blockedDays.day, from, to), eq(blockedDays.isPublicHoliday, false))),
    db
      .select({ day: orders.scheduledDate, n: sql<number>`count(*)::int` })
      .from(orders)
      .where(and(between(orders.scheduledDate, from, to), ne(orders.status, "cancelled")))
      .groupBy(orders.scheduledDate),
    db
      .select({ day: orders.scheduledSecondDate, n: sql<number>`count(*)::int` })
      .from(orders)
      .where(and(between(orders.scheduledSecondDate, from, to), ne(orders.status, "cancelled")))
      .groupBy(orders.scheduledSecondDate),
  ]);
  const manualByDay = new Map(manual.map((row) => [toCalendarDate(row.day), row.reason]));

  const jobs = new Map<CalendarDate, number>();
  for (const row of [...primary, ...secondary]) {
    if (!row.day) continue;
    const day = toCalendarDate(row.day);
    jobs.set(day, (jobs.get(day) ?? 0) + Number(row.n ?? 0));
  }

  const days: AdminDay[] = [];
  for (let cursor = from; compare(cursor, to) <= 0; cursor = addDays(cursor, 1)) {
    const entry = snapshot.blockedDays.get(cursor);
    const reason = manualByDay.get(cursor);
    days.push({
      date: cursor,
      jobs: jobs.get(cursor) ?? 0,
      blocked: reason !== undefined ? { reason } : null,
      holiday: entry?.isPublicHoliday ? entry.reason : null,
      closed: weekday(cursor) === rules.closedWeekday,
    });
  }

  return { closedWeekday: rules.closedWeekday, days };
}

export async function unblockDay(day: CalendarDate): Promise<void> {
  // Public holidays are generated, not manual, so they are not removable here.
  await db
    .delete(blockedDays)
    .where(and(eq(blockedDays.day, day), eq(blockedDays.isPublicHoliday, false)));
}
