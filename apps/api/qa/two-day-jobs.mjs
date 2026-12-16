/**
 * A job longer than a working day also takes the next day:
 * - the planner asks how many days a job takes, without a quote being saved;
 * - booking such a job on a Saturday is refused, naming the Sunday it needs;
 * - on a Friday (Saturday open) it goes through.
 */
import { call, check, register, FROM, TO } from "./lib.mjs";

const stamp = Date.now();
const input = (area) => ({ serviceType: "moving", originAddress: FROM, destinationAddress: TO, calculationMethod: "area", areaSqm: area, extras: {}, crewSize: 2 });

const big = await call("POST", "/api/quotes/duration", { body: { input: input(200) } });
check("A big move takes two working days", big.status === 200 && big.json?.days === 2, `HTTP ${big.status} ${JSON.stringify(big.json)}`);
const small = await call("POST", "/api/quotes/duration", { body: { input: input(30) } });
check("A small move takes one", small.status === 200 && small.json?.days === 1, `HTTP ${small.status} ${JSON.stringify(small.json)}`);

/** The next given weekday (0 = Sunday) at least `ahead` days away. */
function nextWeekday(weekday, ahead = 10) {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() + ahead);
  while (d.getUTCDay() !== weekday) d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}
// Avoid weeks with a holiday on Friday/Saturday/Monday (Christmas, New Year).
function safe(weekday) {
  let ahead = 10;
  for (;;) {
    const day = nextWeekday(weekday, ahead);
    if (!/-12-2[4-9]|-12-3[01]|-01-0[1-2]/.test(day)) return day;
    ahead += 7;
  }
}

const email = `twoday-${stamp}@test.de`;
const token = await register(email);
async function order(day) {
  const q = await call("POST", "/api/quotes", { token, body: { input: { ...input(200), scheduledDate: day } } });
  return call("POST", "/api/orders", { token, body: { quoteId: q.json?.id, contactName: "QA Kunde", contactEmail: email, contactPhone: "+49 176 1234567", scheduledDate: day, scheduledTime: "09:00" } });
}
const saturday = safe(6);
const refused = await order(saturday);
const sunday = new Date(`${saturday}T00:00:00Z`);
sunday.setUTCDate(sunday.getUTCDate() + 1);
check(
  "Booked on a Saturday it is refused, naming the Sunday it would need",
  refused.status === 409 && refused.json?.error?.code === "SLOT_TAKEN" && refused.json?.error?.details?.day === sunday.toISOString().slice(0, 10),
  `HTTP ${refused.status} ${JSON.stringify(refused.json?.error ?? refused.json)}`,
);
const friday = safe(5);
const ok = await order(friday);
check("Booked on a Friday it goes through (Saturday is open)", ok.status === 201, `HTTP ${ok.status} ${JSON.stringify(ok.json?.error ?? "")}`);
