import { describe, expect, it } from "vitest";

import { confirmDeadline, formatDeadline } from "../format.js";

describe("confirmDeadline", () => {
  it("adds the hours and rounds up to the full hour", () => {
    expect(confirmDeadline(new Date("2026-12-14T09:20:00Z"), 24).toISOString()).toBe("2026-12-15T10:00:00.000Z");
  });

  it("keeps an exact hour as it is", () => {
    expect(confirmDeadline(new Date("2026-12-14T09:00:00Z"), 2).toISOString()).toBe("2026-12-14T11:00:00.000Z");
  });

  it("moves a deadline off a Sunday to Monday, same time", () => {
    // Friday 14:00 Berlin + 48 h = Sunday → Monday 14:00.
    expect(confirmDeadline(new Date("2026-12-18T13:00:00Z"), 48).toISOString()).toBe("2026-12-21T13:00:00.000Z");
  });

  it("moves it past Christmas and the Sunday after", () => {
    expect(confirmDeadline(new Date("2026-12-23T10:00:00Z"), 48).toISOString()).toBe("2026-12-28T10:00:00.000Z");
  });

  it("falls back to 48 hours for a missing or broken setting", () => {
    expect(confirmDeadline(new Date("2026-12-14T09:00:00Z"), Number.NaN).toISOString()).toBe("2026-12-16T09:00:00.000Z");
  });
});

describe("formatDeadline", () => {
  it("writes German business time with weekday and 'Uhr'", () => {
    expect(formatDeadline(new Date("2026-12-21T13:00:00Z"), "de")).toBe("Mo., 21.12.2026, 14:00 Uhr");
  });

  it("uses Latin digits in Arabic", () => {
    expect(formatDeadline(new Date("2026-12-21T13:00:00Z"), "ar")).toMatch(/21.*12.*2026.*14:00/);
  });
});
