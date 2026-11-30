import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { classifyDay, type AvailabilityRules, type AvailabilitySnapshot } from "../availability.js";
import { toCalendarDate, type CalendarDate } from "../calendar-date.js";
import { publicHolidaysBetween } from "../holidays.js";

/**
 * The calendar's rules: no daily limit (a platform with many partner
 * companies takes every order), Sundays and NRW holidays shut in any year
 * without anything having been seeded for them, and days the office closes
 * by hand.
 */

const rules: AvailabilityRules = {
  closedWeekday: 0,
  bookingHorizonDays: 180,
  minLeadTimeHours: 48,
  timeZone: "Europe/Berlin",
};

const day = (iso: string): CalendarDate => toCalendarDate(iso);

function snapshot(parts: Partial<AvailabilitySnapshot> = {}): AvailabilitySnapshot {
  return { blockedDays: new Map(), ...parts };
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-11-19T10:00:00Z"));
});

afterEach(() => {
  vi.useRealTimers();
});

describe("no daily limit", () => {
  it("keeps an open working day free, however many orders it already has", () => {
    // Nothing about the number of bookings is even an input any more.
    expect(classifyDay(day("2026-11-25"), rules, snapshot())).toEqual({ date: "2026-11-25", status: "free" });
  });
});

describe("closed days", () => {
  it("closes every Sunday", () => {
    expect(classifyDay(day("2026-11-29"), rules, snapshot()).status).toBe("closed");
  });

  it("reports a day blocked by the office with its reason", () => {
    const friday = day("2026-11-27");
    const snap = snapshot({ blockedDays: new Map([[friday, { reason: "Betriebsurlaub", isPublicHoliday: false }]]) });
    expect(classifyDay(friday, rules, snap)).toMatchObject({ status: "blocked", reason: "Betriebsurlaub" });
  });

  it("reports a public holiday as a holiday", () => {
    const christmas = day("2026-12-25");
    const snap = snapshot({ blockedDays: new Map([[christmas, { reason: "1. Weihnachtstag", isPublicHoliday: true }]]) });
    expect(classifyDay(christmas, rules, snap)).toMatchObject({ status: "holiday", reason: "1. Weihnachtstag" });
  });

  it("keeps the lead time", () => {
    expect(classifyDay(day("2026-11-20"), rules, snapshot()).status).toBe("too_soon");
  });
});

describe("holidays between two days", () => {
  it("finds them across a year boundary", () => {
    const found = publicHolidaysBetween(day("2026-12-20"), day("2027-01-05"));
    expect([...found.keys()]).toEqual(["2026-12-25", "2026-12-26", "2027-01-01"]);
    expect(found.get(day("2026-12-25"))?.name).toBe("1. Weihnachtstag");
  });

  it("finds the NRW state holidays", () => {
    const found = publicHolidaysBetween(day("2026-11-01"), day("2026-11-30"));
    expect(found.get(day("2026-11-01"))?.key).toBe("all_saints");
  });

  it("is empty for a range without one", () => {
    expect(publicHolidaysBetween(day("2026-11-02"), day("2026-11-30")).size).toBe(0);
  });

  it("computes the moving holidays for future years without seeding", () => {
    // Easter 2027 is 28 March: Good Friday 26 March, Whit Monday 17 May.
    const found = publicHolidaysBetween(day("2027-03-01"), day("2027-05-31"));
    expect(found.get(day("2027-03-26"))?.key).toBe("good_friday");
    expect(found.get(day("2027-05-17"))?.key).toBe("whit_monday");
  });
});
