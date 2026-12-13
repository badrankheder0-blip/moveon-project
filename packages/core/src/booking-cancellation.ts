import { toCalendarDate, toInstant } from "./calendar-date.js";

export const FREE_CANCELLATION_HOURS = 48;
export const LATE_CANCELLATION_FEE = "50.00";

/** Bookings use the business's local start time, but the notice is elapsed hours. */
/** The office's cancellation terms (Settings); the constants above are the defaults. */
export interface CancellationPolicy {
  freeHours: number;
  /** Decimal string, e.g. "50.00". */
  fee: string;
}

export const DEFAULT_CANCELLATION_POLICY: CancellationPolicy = { freeHours: FREE_CANCELLATION_HOURS, fee: LATE_CANCELLATION_FEE };

export function bookingCancellationTerms(
  date: string | null,
  time: string | null,
  timeZone: string,
  now: Date,
  policy: CancellationPolicy = DEFAULT_CANCELLATION_POLICY,
) {
  if (!date) return { started: false, fee: "0.00" };

  const startsAt = toInstant(toCalendarDate(date), time ?? "09:00", timeZone);
  const remaining = startsAt.getTime() - now.getTime();
  return {
    started: remaining <= 0,
    fee: remaining > 0 && remaining < policy.freeHours * 3_600_000 ? policy.fee : "0.00",
  };
}
