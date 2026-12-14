import { assertDisposable } from "./guard.mjs";
/**
 * Shared helpers for the dashboard QA scripts. They talk to a running API
 * (pnpm dev) as the owner, staff and customers, the way the dashboard and the
 * website do, and print one line per check.
 *
 * Owner: OWNER_EMAIL / OWNER_PASSWORD (create one with pnpm --filter @mon/db
 * create-user --role super_admin). The two test addresses must geocode.
 */
export const API = process.env.API_URL ?? "http://localhost:4000";
await assertDisposable(API);
export async function call(method, path, { token, body, headers = {} } = {}) {
  const res = await fetch(API + path, { method, headers: { ...(body ? { "Content-Type": "application/json" } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}), Origin: "http://localhost:3200", ...headers }, body: body ? JSON.stringify(body) : undefined });
  const text = await res.text(); let json; try { json = JSON.parse(text); } catch {}
  return { status: res.status, json, text };
}
export const login = async (email, password) => (await call("POST", "/api/auth/login", { body: { email, password } })).json?.accessToken;
export const register = async (email, extra = {}) => (await call("POST", "/api/auth/register", { body: { email, password: "TestPass123!", customerType: "private", fullName: "QA Kunde", firstName: "QA", lastName: "Kunde", phone: "+49 176 1234567", locale: "de", ...extra } })).json?.accessToken;
export function workingDay(ahead) { const d = new Date(); d.setUTCDate(d.getUTCDate() + ahead); if (d.getUTCDay() === 0) d.setUTCDate(d.getUTCDate() + 1); return d.toISOString().slice(0, 10); }
export const FROM = "Königsallee 1, 40212 Düsseldorf", TO = "Schadowstraße 10, 40212 Düsseldorf";
export const results = [];
export function check(label, ok, detail = "") { results.push({ label, ok }); console.log(`  ${ok ? "✓" : "✗"} ${label}${detail ? `  — ${detail}` : ""}`); return ok; }
let ownerToken;
/** The owner's session, for steps only the office takes (confirming a booking). */
export async function ownerSession() {
  ownerToken ??= await login(process.env.OWNER_EMAIL ?? "owner@moveongo.test", process.env.OWNER_PASSWORD ?? "OwnerPass123!");
  return ownerToken;
}
/**
 * A booking, confirmed by the office as it would be on the order page (every
 * booking waits for that); `confirm: false` leaves it new.
 */
export async function book(token, email, { code, ahead = 45, area = 40, confirm = true } = {}) {
  const q = await call("POST", "/api/quotes", { token, body: { input: { serviceType: "moving", originAddress: FROM, destinationAddress: TO, calculationMethod: "area", areaSqm: area, extras: {}, crewSize: 2, ...(code ? { discountCode: code } : {}) } } });
  if (q.status !== 201) return { quote: q };
  const o = await call("POST", "/api/orders", { token, body: { quoteId: q.json.id, contactName: "QA Kunde", contactEmail: email, contactPhone: "+49 176 1234567", scheduledDate: workingDay(ahead), scheduledTime: "09:00" } });
  if (confirm && o.status === 201 && o.json?.status === "quoted") {
    const confirmed = await call("PATCH", `/api/orders/${o.json.id}/status`, { token: await ownerSession(), body: { status: "confirmed" } });
    if (confirmed.status === 200) o.json = { ...o.json, ...confirmed.json };
  }
  return { quote: q, order: o };
}
