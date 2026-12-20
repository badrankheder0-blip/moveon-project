/**
 * The planner books a two-hour arrival window, stored as its start time.
 * Every document writes the window the customer chose ("08:00–10:00 Uhr"),
 * never just the start, so it reads the same as the booking page.
 */
export function arrivalWindowDe(start: string | null | undefined): string {
  if (!start) return "";
  const [h = "0", m = "00"] = start.split(":");
  const from = `${h.padStart(2, "0")}:${m.slice(0, 2).padStart(2, "0")}`;
  const to = `${String(Math.min(Number(h) + 2, 23)).padStart(2, "0")}:${m.slice(0, 2).padStart(2, "0")}`;
  return `${from}–${to} Uhr`;
}
