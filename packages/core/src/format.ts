import { weekday, type CalendarDate } from "./calendar-date.js";
import { publicHolidayOn } from "./holidays.js";
import { DEFAULT_LOCALE, type Locale } from "./locale.js";

/**
 * Locale-aware display formatting, shared by everything that shows a customer
 * a number or a date.
 *
 * It lives here because there are now three consumers and they must agree: the
 * web app renders a price on screen, the mailer renders the same price into an
 * email, and a PDF will render it again. `apps/web/lib/i18n/translate.ts` had
 * the only copy, and a package cannot import from an app — so without this the
 * mailer would have grown a second implementation, and the email would
 * eventually have disagreed with the page it was confirming.
 */

/** Currency, written the way the locale writes it. */
export function formatCurrency(amount: string | number, locale: Locale = DEFAULT_LOCALE): string {
  const parsed = typeof amount === "string" ? Number.parseFloat(amount) : amount;
  const value = Number.isFinite(parsed) ? parsed : 0;
  // Written the way the website and the customer's account write it, so an email
  // never shows a price differently from the page it links to: "€1,328.80" in
  // English and Arabic (Latin digits), "1.328,80 €" / "€1.328,80" in German and Turkish.
  if (locale === "en" || locale === "ar") {
    const abs = Math.abs(value).toLocaleString(locale === "ar" ? "ar-u-nu-latn" : "en-GB", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    const text = `${value < 0 ? "−" : ""}€${abs}`;
    // In Arabic text the euro sign would jump behind the number ("411.02 €"
    // next to "€411.02"): an LTR isolate keeps it in front wherever it lands.
    return locale === "ar" ? `\u2066${text}\u2069` : text;
  }
  return new Intl.NumberFormat(locale === "tr" ? "tr-TR" : "de-DE", { style: "currency", currency: "EUR" }).format(value);
}

/**
 * A calendar day, formatted for the locale.
 *
 * Takes the "YYYY-MM-DD" string the API returns and never constructs a local
 * `Date` from it. `new Date("2026-03-01")` parses as midnight UTC, which west
 * of Greenwich is the previous day — the bug that showed customers a moving
 * date one day earlier than the one they booked.
 */
export function formatCalendarDate(
  isoDate: string,
  locale: Locale = DEFAULT_LOCALE,
  options: Intl.DateTimeFormatOptions = { day: "numeric", month: "long", year: "numeric" },
): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate);
  if (!match) return isoDate;

  const [, year, month, day] = match;

  // Constructed as UTC and formatted as UTC, so the two cancel out and the
  // label is exactly the day that was stored.
  const date = new Date(Date.UTC(Number(year), Number(month) - 1, Number(day)));

  return new Intl.DateTimeFormat(locale, { ...options, timeZone: "UTC" }).format(date);
}

/**
 * A booking time, trimmed to hours and minutes.
 *
 * Postgres `time` comes back as "09:00:00"; the seconds are always zero and
 * showing them makes a simple appointment look like a precise one.
 */
export function formatClockTime(value: string): string {
  const match = /^(\d{2}):(\d{2})/.exec(value);
  return match ? `${match[1]}:${match[2]}` : value;
}

/**
 * The planner books a two-hour arrival window, stored as its start:
 * "08:00" → "08:00–10:00", as the booking page and the account show it.
 */
export function formatArrivalWindow(start: string): string {
  const match = /^(\d{1,2}):(\d{2})/.exec(start);
  if (!match) return start;
  const hour = Number(match[1]);
  return `${String(hour).padStart(2, "0")}:${match[2]}–${String(Math.min(hour + 2, 23)).padStart(2, "0")}:${match[2]}`;
}

/** Hours the office promises to confirm a booking or request in, unless Settings says otherwise. */
export const DEFAULT_CONFIRM_WITHIN_HOURS = 48;

/**
 * When the office has promised to have confirmed a booking or request:
 * `hours` after `from`, rounded up to the full hour ("bis 15:00 Uhr", not
 * "bis 14:37 Uhr"). A deadline that falls on a Sunday or an NRW public
 * holiday moves to the next working day at the same time: nobody answers
 * then, and the promise would be broken before it was made. The hours come
 * from Settings → Company.
 */
export function confirmDeadline(from: Date | string, hours: number, timeZone = "Europe/Berlin"): Date {
  const start = typeof from === "string" ? new Date(from) : from;
  const span = Number.isFinite(hours) && hours > 0 ? hours : DEFAULT_CONFIRM_WITHIN_HOURS;
  const due = new Date(start.getTime() + span * 3_600_000);
  if (due.getUTCMinutes() || due.getUTCSeconds() || due.getUTCMilliseconds()) {
    due.setUTCMinutes(60, 0, 0);
  }
  const dayIn = (at: Date) => new Intl.DateTimeFormat("sv-SE", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(at) as CalendarDate;
  for (let guard = 0; guard < 7; guard += 1) {
    const day = dayIn(due);
    if (weekday(day) !== 0 && !publicHolidayOn(day)) break;
    due.setTime(due.getTime() + 86_400_000);
  }
  return due;
}

/**
 * A moment in German business time, written for the reader:
 * "Fr., 18.12.2026, 15:00 Uhr" · "Fri, 18 Dec 2026, 15:00" ·
 * Arabic and Turkish in their own order (Latin digits in Arabic).
 */
export function formatDeadline(at: Date | string, locale: Locale = DEFAULT_LOCALE, timeZone = "Europe/Berlin"): string {
  const date = typeof at === "string" ? new Date(at) : at;
  const tag = locale === "ar" ? "ar-u-nu-latn" : locale === "tr" ? "tr-TR" : locale === "en" ? "en-GB" : "de-DE";
  const text = new Intl.DateTimeFormat(tag, {
    weekday: "short",
    day: "2-digit",
    month: locale === "de" || locale === "ar" ? "2-digit" : "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
    timeZone,
  }).format(date);
  return locale === "de" ? `${text} Uhr` : text;
}
