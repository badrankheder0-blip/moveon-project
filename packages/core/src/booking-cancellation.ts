import { toCalendarDate, toInstant } from "./calendar-date.js";

export const FREE_CANCELLATION_HOURS = 48;
export const LATE_CANCELLATION_FEE = "50.00";

/** Bookings use the business's local start time, but the notice is elapsed hours. */
export function bookingCancellationTerms(
  date: string | null,
  time: string | null,
  timeZone: string,
  now: Date,
) {
  if (!date) return { started: false, fee: "0.00" };

  const startsAt = toInstant(toCalendarDate(date), time ?? "09:00", timeZone);
  const remaining = startsAt.getTime() - now.getTime();
  return {
    started: remaining <= 0,
    fee: remaining > 0 && remaining < FREE_CANCELLATION_HOURS * 3_600_000 ? LATE_CANCELLATION_FEE : "0.00",
  };
}
