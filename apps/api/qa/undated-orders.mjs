/**
 * An accepted quote can carry the job date; an order without one is counted
 * so the dashboard can flag it, and a date on a closed day is refused.
 */
import { call, login, register, check, workingDay } from "./lib.mjs";
const stamp = Date.now();
const owner = await login(process.env.OWNER_EMAIL ?? "owner@moveongo.test", process.env.OWNER_PASSWORD ?? "OwnerPass123!");
const sunday = (() => { const d = new Date(); d.setUTCDate(d.getUTCDate() + 20); while (d.getUTCDay() !== 0) d.setUTCDate(d.getUTCDate() + 1); return d.toISOString().slice(0, 10); })();
async function sentQuote(n) {
  const email = `uq-${n}-${stamp}@test.de`; const t = await register(email);
  let res; let day = 30;
  do {
    res = await call("POST", "/api/requests", { token: t, body: { customerType: "private", contactName: "Und Ated", contactFirstName: "Und", contactLastName: "Ated", contactEmail: email, contactPhone: "+49 176 1234567", locale: "de", jobs: [{ service: "renovation", address: "Königsallee 1, 40212 Düsseldorf", date: workingDay(day), summary: "Malerarbeiten" }] } });
    day += 1;
  } while (res.status === 409);
  const ref = res.json?.reference; if (!ref) console.log("request", res.status, res.json?.error?.message);
  const q = ((await call("GET", "/api/sales-quotes?limit=100", { token: owner })).json?.quotes ?? []).find((r) => r.requestReference === ref);
  await call("PATCH", `/api/sales-quotes/${q.id}`, { token: owner, body: { lines: [{ description: "Malerarbeiten", qty: 10, unitNet: 20 }] } });
  await call("POST", `/api/sales-quotes/${q.id}/send`, { token: owner });
  return q.id;
}
const before = (await call("GET", "/api/admin/counts", { token: owner })).json?.undatedOrders ?? 0;

const q1 = await sentQuote(1);
const day = workingDay(33);
const dated = await call("POST", `/api/sales-quotes/${q1}/accept`, { token: owner, body: { scheduledDate: day, scheduledTime: "08:30" } });
const o1 = (await call("GET", `/api/orders/${dated.json?.order?.id}`, { token: owner })).json;
check("Accepted with a job date: the order is in the calendar", o1?.scheduledDate === day && o1?.scheduledTime?.startsWith("08:30"), `${o1?.scheduledDate} ${o1?.scheduledTime}`);

const q2 = await sentQuote(2);
const bad = await call("POST", `/api/sales-quotes/${q2}/accept`, { token: owner, body: { scheduledDate: sunday } });
check("A Sunday is refused, and the quote stays open", bad.status === 409 && ((await call("GET", `/api/sales-quotes/${q2}`, { token: owner })).json?.quote?.status ?? "sent") === "sent", `HTTP ${bad.status}`);
const past = await call("POST", `/api/sales-quotes/${q2}/accept`, { token: owner, body: { scheduledDate: "2026-01-05" } });
check("A past date is refused", past.status === 422, `HTTP ${past.status}`);

const undated = await call("POST", `/api/sales-quotes/${q2}/accept`, { token: owner, body: {} });
check("Accepted without a date still works", undated.status === 200 && !!undated.json?.order?.id, `HTTP ${undated.status}`);
const after = (await call("GET", "/api/admin/counts", { token: owner })).json?.undatedOrders ?? 0;
check("The dashboard counts it as missing a date", after === before + 1, `${before} → ${after}`);
await call("PATCH", `/api/orders/${undated.json?.order?.id}`, { token: owner, body: { answers: { "dates.date": workingDay(34) } } });
const fixed = (await call("GET", "/api/admin/counts", { token: owner })).json?.undatedOrders ?? 0;
check("Once the office sets the date, it leaves the count", fixed === before, `${after} → ${fixed}`);
