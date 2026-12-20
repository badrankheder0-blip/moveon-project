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
  // The planner always sends who the invoice goes to; bookings made here do the same unless a test says otherwise.
  if (method === "POST" && path === "/api/orders" && body && !("billing" in body)) {
    body = { ...body, billing: { payer: "self", name: body.contactName ?? "QA Kunde", address: "Hohe Straße 10, 50667 Köln" } };
  }
  if (body && body.billing === null) {
    const { billing: _none, ...rest } = body;
    body = rest;
  }
  const res = await fetch(API + path, { method, headers: { ...(body ? { "Content-Type": "application/json" } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}), Origin: "http://localhost:3200", ...headers }, body: body ? JSON.stringify(body) : undefined });
  const text = await res.text(); let json; try { json = JSON.parse(text); } catch {}
  return { status: res.status, json, text };
}
export const login = async (email, password) => (await call("POST", "/api/auth/login", { body: { email, password } })).json?.accessToken;
export const register = async (email, extra = {}) => (await call("POST", "/api/auth/register", { body: { email, password: "TestPass123!", customerType: "private", fullName: "QA Kunde", firstName: "QA", lastName: "Kunde", phone: "+49 176 1234567", locale: "de", ...extra } })).json?.accessToken;
/** A day `ahead` days out, moved on until neither it nor the `span - 1` days after it is a Sunday (a big move takes two days). */
/**
 * Confirms a test account's email the way the customer does: the link from
 * the verification mail in the local outbox (MAIL_OUTBOX_DIR). An office offer
 * only reaches a confirmed account.
 */
export async function verifyEmail(email) {
  const { readdirSync, readFileSync } = await import("node:fs");
  const outbox = process.env.MAIL_OUTBOX_DIR ?? new URL("../.mail-outbox", import.meta.url).pathname;
  for (let attempt = 0; attempt < 20; attempt++) {
    const mail = readdirSync(outbox)
      .map((name) => readFileSync(`${outbox}/${name}`, "utf8"))
      .filter((raw) => raw.includes(`To:      ${email}`) && raw.includes("email-bestaetigen?token="))
      .pop();
    const token = mail?.replace(/=\r?\n/g, "").match(/email-bestaetigen\?token=([A-Za-z0-9_%.\-]+)/)?.[1];
    if (token) return (await call("POST", "/api/auth/verify-email", { body: { token: decodeURIComponent(token) } })).status;
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  return 0;
}

export function workingDay(ahead, span = 1) {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() + ahead);
  const sundayWithin = () => Array.from({ length: span }, (_, i) => (d.getUTCDay() + i) % 7).includes(0);
  while (sundayWithin()) d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}
export const FROM = "Königsallee 1, 40212 Düsseldorf", TO = "Schadowstraße 10, 40212 Düsseldorf";

/** Today in Berlin, "2026-12-17": the business's calendar day. */
export const berlinToday = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Berlin" }).format(new Date());

/**
 * Completes an order as the office does. Test orders lie weeks ahead, and
 * finishing before the booked day asks for the day the work was done: today.
 */
export const complete = (id, token) => call("PATCH", `/api/orders/${id}/status`, { token, body: { status: "completed", completedOn: berlinToday() } });

/**
 * The order's live invoice. Completing an order (or cancelling it with a fee)
 * drafts it on its own now; one is created only when none is there.
 */
export async function invoiceFor(orderId, token) {
  const live = ((await call("GET", `/api/invoices?orderId=${orderId}`, { token })).json?.invoices ?? []).find((inv) => inv.status !== "cancelled");
  if (live) return live;
  return (await call("POST", "/api/invoices", { token, body: { orderId } })).json?.invoice;
}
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
export async function book(token, email, { code, ahead = 45, area = 40, confirm = true, extra = {} } = {}) {
  const q = await call("POST", "/api/quotes", { token, body: { input: { serviceType: "moving", originAddress: FROM, destinationAddress: TO, calculationMethod: "area", areaSqm: area, extras: {}, crewSize: 2, ...(code ? { discountCode: code } : {}) } } });
  if (q.status !== 201) return { quote: q };
  const o = await call("POST", "/api/orders", { token, body: { quoteId: q.json.id, contactName: "QA Kunde", contactEmail: email, contactPhone: "+49 176 1234567", scheduledDate: workingDay(ahead, 2), scheduledTime: "09:00", ...extra } });
  if (confirm && o.status === 201 && o.json?.status === "quoted") {
    const confirmed = await call("PATCH", `/api/orders/${o.json.id}/status`, { token: await ownerSession(), body: { status: "confirmed" } });
    if (confirmed.status === 200) o.json = { ...o.json, ...confirmed.json };
  }
  return { quote: q, order: o };
}
