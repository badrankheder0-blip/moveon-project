import { describe, expect, it } from "vitest";

import { bookingCancellationTerms } from "../booking-cancellation.js";

const berlin = "Europe/Berlin";

describe("booking cancellation", () => {
  it.each([
    ["2026-12-11T08:59:59Z", "0.00"],
    ["2026-12-11T09:00:00Z", "0.00"],
    ["2026-12-11T09:00:01Z", "50.00"],
    ["2026-12-13T08:59:59Z", "50.00"],
  ])("uses the exact 48-hour cutoff at %s", (now, fee) => {
    expect(bookingCancellationTerms("2026-12-13", "10:00", berlin, new Date(now))).toEqual({ started: false, fee });
  });

  it("compares elapsed hours when the clocks change in Berlin", () => {
    const now = new Date("2026-03-27T08:00:00Z");
    expect(bookingCancellationTerms("2026-03-29", "09:00", berlin, now)).toEqual({ started: false, fee: "50.00" });
  });

  it("marks the appointment as started at the scheduled time and honours unscheduled bookings", () => {
    const now = new Date("2026-12-13T08:00:00Z");
    expect(bookingCancellationTerms("2026-12-13", null, berlin, now)).toEqual({ started: true, fee: "0.00" });
    expect(bookingCancellationTerms(null, null, berlin, now)).toEqual({ started: false, fee: "0.00" });
  });
});
