/**
 * Bank details in the confirmations: paying by transfer puts the company's
 * IBAN and the order reference in the confirmation (auto-confirmed and
 * confirmed by the office, in the customer's language); paying cash does not.
 * Needs an IBAN under Einstellungen → Firma; without one it stops and says so.
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { call, login, register, check, workingDay } from "./lib.mjs";
const OUT = new URL("../.mail-outbox", import.meta.url).pathname;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const mail = (to, since) => readdirSync(OUT).filter((n) => statSync(`${OUT}/${n}`).mtimeMs >= since).map((n) => readFileSync(`${OUT}/${n}`, "utf8")).filter((r) => r.includes(`To:      ${to}`));
const owner = await login(process.env.OWNER_EMAIL ?? "owner@moveongo.test", process.env.OWNER_PASSWORD ?? "OwnerPass123!");
const stamp = Date.now();
const settings = (await call("GET", "/api/site/settings", { token: owner })).json?.settings ?? [];
const IBAN = String(settings.find((row) => row.key === "company.iban")?.value ?? "").trim();
if (!IBAN) {
  console.log("  - skipped: no IBAN under Einstellungen → Firma, so no confirmation can carry one");
  process.exit(0);
}
async function booking(pay, area, locale = "de") {
  const email = `bank-${pay.length}-${area}-${locale}-${stamp}@test.de`; const t = await register(email, { locale });
  const q = await call("POST", "/api/quotes", { token: t, body: { input: { serviceType: "moving", originAddress: "Königsallee 1, 40212 Düsseldorf", destinationAddress: "Schadowstraße 10, 40212 Düsseldorf", calculationMethod: "area", areaSqm: area, extras: {}, crewSize: 2 } } });
  const since = Date.now();
  // Earlier runs fill a day up: the next one is tried when it is full.
  let o;
  for (let ahead = 62; ahead < 90; ahead += 1) {
    o = await call("POST", "/api/orders", { token: t, body: { quoteId: q.json?.id, contactName: "Bank Test", contactEmail: email, contactPhone: "+49 176 1234567", scheduledDate: workingDay(ahead), scheduledTime: "09:00", locale, notes: `Buchungsplaner\nZahlungswunsch: ${pay}` } });
    if (o.status !== 409) break;
  }
  if (o.status !== 201) console.log("   booking", pay, area, "→", o.status, q.status, o.json?.error?.message ?? q.json?.error?.message);
  return { email, order: o.json, since, status: o.status };
}
/** The office confirms: that is when the customer gets the confirmation and how to pay. */
async function confirm(order) {
  await call("PATCH", `/api/orders/${order?.id}/status`, { token: owner, body: { status: "confirmed" } });
}
const a = await booking("Überweisung", 40); await wait(1500);
check("A new booking waits for the office: no bank details yet", a.order?.status === "quoted" && mail(a.email, a.since).every((m) => !m.includes(IBAN)), `${a.order?.status}`);
await confirm(a.order); await wait(2500);
const ma = mail(a.email, a.since);
check("Confirmed, paying by transfer: the confirmation carries the IBAN and the reference", ma.some((m) => m.includes(IBAN) && m.includes(`Verwendungszweck: ${a.order?.reference}`)), `${ma.length} mails`);
const c = await booking("bar bei Abschluss", 40); await confirm(c.order); await wait(2500);
check("Paying cash: no bank details", mail(c.email, c.since).every((m) => !m.includes(IBAN)), `${mail(c.email, c.since).length} mails`);
const b = await booking("Überweisung", 260); await wait(1000);
const since = Date.now();
await call("PATCH", `/api/orders/${b.order?.id}/status`, { token: owner, body: { status: "confirmed" } }); await wait(2000);
const mb = mail(b.email, since);
check("Confirmed by the office: the confirmation carries the IBAN", mb.some((m) => /bestätigt/.test(m) && m.includes(IBAN)), `${b.order?.status} → ${mb.map((m) => m.match(/^Subject:\s+(.+)$/m)?.[1]).join(" | ")}`);
const ar = await booking("Überweisung", 40, "ar"); await confirm(ar.order); await wait(2500);
check("In Arabic the details are in Arabic", mail(ar.email, ar.since).some((m) => m.includes("مرجع التحويل")), "");
