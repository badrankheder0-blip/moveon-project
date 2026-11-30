import {
  addDays,
  compare,
  differenceInDays,
  isBefore,
  today,
  weekday,
  type CalendarDate,
} from "./calendar-date.js";

/**
 * Booking availability rules.
 *
 * These are pure predicates over already-fetched data. The *enforcement*
 * happens in the database inside a locking transaction (see
 * `availability.service.ts`) — this module decides what to render, not what is
 * allowed to be written.
 *
 * ## No daily limit
 *
 * m.on is a platform with many partner companies per city, so there is no
 * cap on how many orders a day takes: a day is either open or shut. What shuts
 * it is the closed weekday (Sunday), a public holiday, a day the office closed
 * by hand, and — for the customer's calendar — the lead time and the booking
 * horizon. The old "N per day" limit, and the second van counting twice
 * against it, are gone on purpose.
 */

export type DayStatus =
  | "past"
  | "too_soon"
  | "beyond_horizon"
  | "closed"
  | "holiday"
  | "blocked"
  | "free";

export interface AvailabilityRules {
  /** 0 = Sunday. */
  closedWeekday: number;
  bookingHorizonDays: number;
  minLeadTimeHours: number;
  timeZone: string;
}

export interface AvailabilitySnapshot {
  /** Days closed manually or for a public holiday. */
  blockedDays: ReadonlyMap<CalendarDate, { reason: string; isPublicHoliday: boolean }>;
}

export interface DayAvailability {
  date: CalendarDate;
  status: DayStatus;
  reason?: string;
}

/** Classifies one day. */
export function classifyDay(
  date: CalendarDate,
  rules: AvailabilityRules,
  snapshot: AvailabilitySnapshot,
): DayAvailability {
  const currentDay = today(rules.timeZone);
  const none = (status: DayStatus, reason?: string): DayAvailability => ({
    date,
    status,
    ...(reason ? { reason } : {}),
  });

  if (isBefore(date, currentDay)) {
    return none("past");
  }

  // Crews need notice. A job "tomorrow" booked at 23:00 is not workable.
  const leadDays = Math.ceil(rules.minLeadTimeHours / 24);
  if (differenceInDays(currentDay, date) < leadDays) {
    return none("too_soon");
  }

  if (differenceInDays(currentDay, date) > rules.bookingHorizonDays) {
    return none("beyond_horizon");
  }

  if (weekday(date) === rules.closedWeekday) {
    return none("closed");
  }

  const blocked = snapshot.blockedDays.get(date);
  if (blocked) {
    return none(blocked.isPublicHoliday ? "holiday" : "blocked", blocked.reason);
  }

  return { date, status: "free" };
}

/** Classifies an inclusive range, for rendering a month view in one pass. */
export function classifyRange(
  from: CalendarDate,
  to: CalendarDate,
  rules: AvailabilityRules,
  snapshot: AvailabilitySnapshot,
): DayAvailability[] {
  if (compare(from, to) > 0) {
    throw new RangeError(`Range start ${from} is after its end ${to}`);
  }

  const days: DayAvailability[] = [];

  for (let cursor = from; compare(cursor, to) <= 0; cursor = addDays(cursor, 1)) {
    days.push(classifyDay(cursor, rules, snapshot));
  }

  return days;
}

export function isBookable(day: DayAvailability): boolean {
  return day.status === "free";
}

/**
 * Finds the next consecutive bookable day after `date`.
 *
 * A job estimated over one working day needs a second, directly following day,
 * and that day must also be open.
 */
export function nextConsecutiveBookableDay(
  date: CalendarDate,
  rules: AvailabilityRules,
  snapshot: AvailabilitySnapshot,
): CalendarDate | null {
  const candidate = addDays(date, 1);
  const classified = classifyDay(candidate, rules, snapshot);

  return isBookable(classified) ? candidate : null;
}

/** True when the estimate exceeds one working day, so a second day is needed. */
export function requiresSecondDay(estimatedHours: number, hoursPerWorkday = 8): boolean {
  return estimatedHours > hoursPerWorkday;
}
