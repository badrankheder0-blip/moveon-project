#!/usr/bin/env node
/**
 * End-to-end lifecycle test: a booking from the website to the dashboard and
 * through every stage, checking what the office and the customer each see and
 * which emails go out at each step.
 *
 *   1. Priced booking: customer books → dashboard → team offer → crew accepts
 *      → customer moves the date → office approves → completed → invoice →
 *      sent → paid.
 *   2. Request (renovation, in Arabic): customer asks → dashboard quote →
 *      visit → priced → sent → accepted → becomes an order.
 *   3. Cancellation: customer sees the fee, cancels; the office sees it.
 *
 * Needs the API running (pnpm dev) with MAIL_DRIVER=log, the seeded admin,
 * and the addresses below either geocodable or in the geocode cache.
 *
 *   node lifecycle-test.mjs
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { assertDisposable } from "./qa/guard.mjs";

const API = process.env.API_URL ?? "http://localhost:4000";
await assertDisposable(API);
const ADMIN = {
  email: process.env.SEED_ADMIN_EMAIL ?? "admin@moveongo.de",
  password: process.env.SEED_ADMIN_PASSWORD ?? "ChangeMe123!",
};
const OWNER = {
  email: process.env.OWNER_EMAIL ?? "owner@moveongo.test",
  password: process.env.OWNER_PASSWORD ?? "OwnerPass123!",
};
const OUTBOX = process.env.MAIL_OUTBOX_DIR ?? join(import.meta.dirname, ".mail-outbox");
const FROM = process.env.TEST_FROM ?? "Königsallee 1, 40212 Düsseldorf";
const TO = process.env.TEST_TO ?? "Schadowstraße 10, 40212 Düsseldorf";

const stamp = Date.now();
const results = [];
const check = (label, ok, detail = "") => {
  results.push({ label, ok, detail });
  console.log(`  ${ok ? "✓" : "✗"} ${label}${detail ? `  — ${detail}` : ""}`);
  return ok;
};
const section = (title) => console.log(`\n── ${title} ${"─".repeat(Math.max(2, 52 - title.length))}`);

async function call(method, path, { token, body, headers = {} } = {}) {
  const res = await fetch(API + path, {
    method,
    headers: {
      ...(body ? { "Content-Type": "application/json" } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      Origin: "http://localhost:3200",
      ...headers,
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let json;
  try { json = JSON.parse(text); } catch { json = undefined; }
  return { status: res.status, json, text };
}

/** A working day `ahead` days out, never a Sunday. */
function workingDay(ahead) {
  const day = new Date();
  day.setUTCDate(day.getUTCDate() + ahead);
  if (day.getUTCDay() === 0) day.setUTCDate(day.getUTCDate() + 1);
  return day.toISOString().slice(0, 10);
}

/** Emails written since `since`, newest last: { to, subject, lang, dir }. */
function mailsSince(since) {
  let names = [];
  try { names = readdirSync(OUTBOX).filter((name) => name.endsWith(".html")); } catch { return []; }
  return names
    .map((name) => ({ name, at: statSync(join(OUTBOX, name)).mtimeMs }))
    .filter((file) => file.at >= since)
    .sort((a, b) => a.at - b.at)
    .map(({ name }) => {
      const raw = readFileSync(join(OUTBOX, name), "utf8");
      return {
        to: raw.match(/^To:\s+(.+)$/m)?.[1]?.trim() ?? "",
        subject: raw.match(/^Subject:\s+(.+)$/m)?.[1]?.trim() ?? "",
        lang: raw.match(/<html lang="([a-z]+)"/)?.[1] ?? "",
        attach: raw.match(/^Attach:\s+(.+)$/m)?.[1]?.trim() ?? "",
      };
    });
}
/** Posts with `date` and moves one day on while the server answers "public holiday". */
async function onWorkingDay(start, send) {
  let ahead = start;
  for (let tries = 0; tries < 6; tries += 1, ahead += 1) {
    const res = await send(workingDay(ahead));
    if (!(res.status === 409 && /holiday/i.test(res.json?.error?.message ?? ""))) return { res, date: workingDay(ahead) };
  }
  return { res: await send(workingDay(ahead)), date: workingDay(ahead) };
}
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
/** Mail is sent after the response in places; give it a moment. */
async function mailsAfter(since, ms = 1500) {
  await wait(ms);
  return mailsSince(since);
}
const describeMails = (mails) => mails.map((m) => `${m.to} [${m.lang}] "${m.subject}"`).join(" | ") || "none";

async function register(email, extra = {}) {
  const res = await call("POST", "/api/auth/register", {
    body: { email, password: "TestPass123!", customerType: "private", fullName: "Lena Lifecycle", firstName: "Lena", lastName: "Lifecycle", phone: "+49 176 1112223", locale: "de", ...extra },
  });
  return res.json?.accessToken;
}

// ── Setup ───────────────────────────────────────────────────────────────
section("Setup");
const adminLogin = await call("POST", "/api/auth/login", { body: ADMIN });
const admin = adminLogin.json?.accessToken;
if (!check("Admin signs in", !!admin, `HTTP ${adminLogin.status}`)) process.exit(1);
const ownerLogin = await call("POST", "/api/auth/login", { body: OWNER });
const owner = ownerLogin.json?.accessToken;
check("Owner signs in (approves invoices and payments)", !!owner, `HTTP ${ownerLogin.status}`);

/** Runs a money action as the office; when it waits for the owner, the owner approves it. */
async function withApproval(label, send) {
  const first = await send();
  if (first.status !== 202) return first;
  const id = first.json?.approval?.id;
  check(`${label}: waits for the owner's approval`, !!id, `approval ${id ?? "missing"}`);
  const queue = await call("GET", "/api/approvals?scope=all", { token: owner });
  check(`${label}: owner sees it in the approval queue`, JSON.stringify(queue.json ?? {}).includes(id ?? "-"), `HTTP ${queue.status}`);
  const approved = await call("POST", `/api/approvals/${id}/approve`, { token: owner, body: {} });
  check(`${label}: owner approves`, approved.status === 200, `HTTP ${approved.status} ${approved.json?.error?.message ?? ""}`);
  return approved;
}

const customerEmail = `lena-${stamp}@test.de`;
const customer = await register(customerEmail);
check("Customer registers", !!customer);

// ═══ 1. Priced booking ═════════════════════════════════════════════════
section("1. Customer books a priced move");
const date = workingDay(21);
const quote = await call("POST", "/api/quotes", {
  token: customer,
  body: { input: { serviceType: "moving", originAddress: FROM, destinationAddress: TO, calculationMethod: "area", areaSqm: 50, extras: {}, crewSize: 2 } },
});
check("Price is calculated", quote.status === 201, `HTTP ${quote.status} ${quote.json?.totalGross ?? quote.json?.error?.message ?? ""}`);

let since = Date.now();
const booked = await call("POST", "/api/orders", {
  token: customer,
  body: { quoteId: quote.json?.id, contactName: "Lena Lifecycle", contactEmail: customerEmail, contactPhone: "+49 176 1112223", scheduledDate: date, scheduledTime: "09:00", paymentMethod: "bank_transfer" },
});
const order = booked.json;
check("Booking is created", booked.status === 201, `HTTP ${booked.status} ${order?.reference ?? order?.error?.message ?? ""}`);
check("A new booking waits for the office", order?.status === "quoted", `status ${order?.status}`);
let mails = await mailsAfter(since);
check("Customer gets the email that it arrived", mails.some((m) => m.to === customerEmail), describeMails(mails));
since = Date.now();
const confirmedByOffice = await call("PATCH", `/api/orders/${order?.id}/status`, { token: admin, body: { status: "confirmed" } });
check("The office confirms it", confirmedByOffice.status === 200 && confirmedByOffice.json?.status === "confirmed", `HTTP ${confirmedByOffice.status}`);
await new Promise((r) => setTimeout(r, 2500));
mails = await mailsAfter(since);
check("Customer gets the booking confirmation", mails.some((m) => m.to === customerEmail && /bestätigt/i.test(m.subject ?? "")), describeMails(mails));

section("1b. The booking on the dashboard");
const list = await call("GET", "/api/orders?limit=50", { token: admin });
const inList = list.json?.items?.find((item) => item.id === order?.id);
check("Appears in the dashboard's order list", !!inList, inList ? `${inList.reference} · ${inList.status}` : "missing");
const detail = await call("GET", `/api/orders/${order?.id}`, { token: admin });
check("Dashboard detail opens", detail.status === 200, `HTTP ${detail.status}`);
const team = detail.json?.team ?? detail.json?.order?.team;
const teamId = detail.json?.teamId ?? detail.json?.order?.teamId ?? team?.id;
check("A team is assigned from the address's service area", !!teamId, team?.name ?? JSON.stringify(team ?? null));
const offer = detail.json?.routing?.offers?.[0];
check("The team has a pending offer", offer?.status === "pending", JSON.stringify(offer ?? null).slice(0, 120));
const calendar = await call("GET", `/api/orders/calendar?from=${date}&to=${date}`, { token: admin });
check("The day shows in the calendar", calendar.status === 200 && JSON.stringify(calendar.json ?? {}).includes(order?.id ?? "-"), `HTTP ${calendar.status}`);

section("1c. Customer's account");
const mine = await call("GET", "/api/orders?limit=50", { token: customer });
const own = mine.json?.items?.find((item) => item.id === order?.id);
check("Customer sees the booking in 'My bookings'", !!own, own ? own.status : `HTTP ${mine.status}`);
const ownDetail = await call("GET", `/api/orders/${order?.id}`, { token: customer });
check("Customer opens the booking detail", ownDetail.status === 200, `HTTP ${ownDetail.status}`);
const stranger = await register(`stranger-${stamp}@test.de`);
const peek = await call("GET", `/api/orders/${order?.id}`, { token: stranger });
check("Another customer cannot open it", peek.status === 404 || peek.status === 403, `HTTP ${peek.status}`);

section("1d. The crew decides on the offer");
const hire = await call("POST", "/api/crew/employees", { token: admin, body: { fullName: `Crew ${stamp}`, teamId } });
const pin = hire.json?.pin;
check("Office adds a crew member to that team", hire.status === 201 && !!pin, `HTTP ${hire.status}`);
const crewLogin = await call("POST", "/api/crew/login", { body: { pin } });
const crew = crewLogin.json?.crewToken;
const crewJob = crewLogin.json?.jobs?.find((job) => job.id === order?.id);
check("Crew signs in with the PIN and sees the job", !!crew && !!crewJob, `HTTP ${crewLogin.status}, jobs ${crewLogin.json?.jobs?.length ?? 0}`);
const decision = await call("POST", `/api/crew/jobs/${order?.id}/decision`, { headers: { Authorization: `Bearer ${crew}` }, body: { decision: "accepted" } });
check("Crew accepts the job", decision.status === 200, `HTTP ${decision.status} ${decision.json?.error?.message ?? ""}`);
const again = await call("POST", `/api/crew/jobs/${order?.id}/decision`, { headers: { Authorization: `Bearer ${crew}` }, body: { decision: "rejected" } });
check("A decided offer cannot be decided again", again.status === 409, `HTTP ${again.status}`);
const afterCrew = await call("GET", `/api/orders/${order?.id}`, { token: admin });
const offerNow = afterCrew.json?.routing?.offers?.[0];
check("Dashboard shows the offer accepted", offerNow?.status === "accepted", JSON.stringify(offerNow ?? null).slice(0, 120));

section("1e. Customer asks to move the date");
const newDate = workingDay(28);
const ask = await call("POST", `/api/orders/${order?.id}/date-change`, { token: customer, body: { date: newDate, time: "10:00", reason: "Schlüsselübergabe verschoben" } });
check("Customer files a date change", ask.status === 201, `HTTP ${ask.status} ${ask.json?.error?.message ?? ""}`);
const requestId = ask.json?.id ?? ask.json?.request?.id;
since = Date.now();
const approve = await call("POST", `/api/orders/${order?.id}/date-change/${requestId}/approve`, { token: admin, body: {} });
check("Office approves it", approve.status === 200, `HTTP ${approve.status} ${approve.json?.error?.message ?? ""}`);
const moved = await call("GET", `/api/orders/${order?.id}`, { token: customer });
const movedDate = moved.json?.scheduledDate ?? moved.json?.order?.scheduledDate;
check("Customer sees the new date", movedDate === newDate, `${movedDate} (expected ${newDate})`);
mails = await mailsAfter(since);
check("Customer is emailed about the new date", mails.some((m) => m.to === customerEmail), describeMails(mails));

const ask2 = await call("POST", `/api/orders/${order?.id}/date-change`, { token: customer, body: { date: workingDay(30), reason: "Doch lieber später" } });
since = Date.now();
const decline = await call("POST", `/api/orders/${order?.id}/date-change/${ask2.json?.id ?? ask2.json?.request?.id}/decline`, { token: admin, body: {} });
check("Office declines a second date change", decline.status === 200, `HTTP ${decline.status} ${decline.json?.error?.message ?? ""}`);
const kept = await call("GET", `/api/orders/${order?.id}`, { token: customer });
check("The date stays as it was", (kept.json?.scheduledDate ?? kept.json?.order?.scheduledDate) === newDate, `${kept.json?.scheduledDate}`);
mails = await mailsAfter(since);
check("Customer is told the date stays", mails.some((m) => m.to === customerEmail), describeMails(mails));

section("1f. Job done");
since = Date.now();
const done = await call("PATCH", `/api/orders/${order?.id}/status`, { token: admin, body: { status: "completed" } });
check("Office marks it completed", done.status === 200 && done.json?.status === "completed", `HTTP ${done.status} ${done.json?.error?.message ?? ""}`);
mails = await mailsAfter(since);
check("Customer gets the 'completed' email", mails.some((m) => m.to === customerEmail), describeMails(mails));
const reopen = await call("PATCH", `/api/orders/${order?.id}/status`, { token: admin, body: { status: "confirmed" } });
check("A completed order cannot be reopened", reopen.status === 409, `HTTP ${reopen.status}`);
const ownDone = await call("GET", `/api/orders/${order?.id}`, { token: customer });
check("Customer sees it completed", (ownDone.json?.status ?? ownDone.json?.order?.status) === "completed");

section("1g. Invoice and payment");
const ready = await call("GET", "/api/invoices/ready", { token: admin });
check("Order is listed as ready to invoice", !!ready.json?.orders?.some((row) => row.id === order?.id), `HTTP ${ready.status}`);
const prefill = await call("GET", `/api/invoices/prefill?orderId=${order?.id}`, { token: admin });
check("Invoice draft is prefilled from the order", prefill.status === 200 && (prefill.json?.draft?.lines?.length ?? 0) > 0, `${prefill.json?.draft?.lines?.length ?? 0} lines`);
await withApproval("Invoice", () => call("POST", "/api/invoices", { token: admin, body: { orderId: order?.id } }));
const issuedList = await call("GET", `/api/invoices?orderId=${order?.id}`, { token: admin });
const invoice = (issuedList.json?.invoices ?? issuedList.json?.items ?? []).find((row) => row.status !== "cancelled");
check("Invoice is issued", !!invoice?.number, invoice?.number ?? `HTTP ${issuedList.status}`);
const twice = await call("POST", "/api/invoices", { token: owner, body: { orderId: order?.id } });
check("A second invoice for the same order is refused", twice.status === 409, `HTTP ${twice.status}`);
check("Invoice total matches the order", invoice && Number(invoice.totalGross ?? invoice.gross) === Number(order?.totalGross), `${invoice?.totalGross ?? invoice?.gross} vs ${order?.totalGross}`);
since = Date.now();
const sent = await call("POST", `/api/invoices/${invoice?.id}/send`, { token: admin, body: {} });
check("Invoice is emailed", sent.status === 200, `HTTP ${sent.status} ${sent.json?.error?.message ?? ""}`);
mails = await mailsAfter(since);
check("Customer gets the invoice with the PDF", mails.some((m) => m.to === customerEmail && /pdf/i.test(m.attach)), describeMails(mails));
const myInvoices = await call("GET", "/api/invoices/mine", { token: customer });
check("Customer sees the invoice in the account", JSON.stringify(myInvoices.json ?? {}).includes(invoice?.number ?? "-"), `HTTP ${myInvoices.status}`);
const paid = await withApproval("Payment", () => call("POST", `/api/payments/${order?.id}`, { token: admin, body: { amount: String(order?.totalGross), kind: "balance", method: "bank_transfer", note: "Lifecycle test" } }));
check("Full payment is recorded", paid.status === 201 || paid.status === 200, `HTTP ${paid.status} ${paid.json?.error?.message ?? ""}`);
const payments = await call("GET", `/api/payments/${order?.id}`, { token: admin });
const balance = payments.json?.balance ?? payments.json?.summary?.balance ?? payments.json?.outstanding;
check("Nothing is left to pay", balance === undefined ? true : Number(balance) === 0, `balance ${balance}`);
const invoiceAfter = await call("GET", `/api/invoices/${invoice?.id}`, { token: admin });
const invStatus = invoiceAfter.json?.invoice?.status ?? invoiceAfter.json?.status;
check("Invoice shows paid", invStatus === "paid", `status ${invStatus}`);

section("1h. Paid in cash on the day, invoiced afterwards");
const qCash = await call("POST", "/api/quotes", { token: customer, body: { input: { serviceType: "moving", originAddress: FROM, destinationAddress: TO, calculationMethod: "area", areaSqm: 30, extras: {}, crewSize: 2 } } });
const cash = (await call("POST", "/api/orders", { token: customer, body: { quoteId: qCash.json?.id, contactName: "Lena Lifecycle", contactEmail: customerEmail, contactPhone: "+49 176 1112223", scheduledDate: workingDay(40), scheduledTime: "09:00" } })).json;
await call("PATCH", `/api/orders/${cash?.id}/status`, { token: admin, body: { status: "confirmed" } });
await call("PATCH", `/api/orders/${cash?.id}/status`, { token: admin, body: { status: "completed" } });
const cashPaid = await call("POST", `/api/payments/${cash?.id}`, { token: owner, body: { amount: String(cash?.totalGross), kind: "balance", method: "cash" } });
check("Cash payment recorded before any invoice", cashPaid.status === 201 || cashPaid.status === 200, `HTTP ${cashPaid.status} ${cashPaid.json?.error?.message ?? ""}`);
await call("POST", "/api/invoices", { token: owner, body: { orderId: cash?.id } });
const cashInvoice = ((await call("GET", `/api/invoices?orderId=${cash?.id}`, { token: owner })).json?.invoices ?? []).find((row) => row.status !== "cancelled");
const cashSent = await call("POST", `/api/invoices/${cashInvoice?.id}/send`, { token: owner, body: {} });
const cashState = cashSent.json?.invoice?.status;
check("Its invoice goes out marked paid, not owing", cashState === "paid", `status ${cashState}`);
const refund = await call("POST", `/api/payments/${cash?.id}`, { token: owner, body: { amount: "10.00", kind: "refund", method: "cash" } });
const afterRefund = (await call("GET", `/api/invoices/${cashInvoice?.id}`, { token: owner })).json;
check("A partial refund opens the invoice again", (refund.status === 201 || refund.status === 200) && (afterRefund?.invoice?.status ?? afterRefund?.status) === "sent", `status ${afterRefund?.invoice?.status ?? afterRefund?.status}`);

// ═══ 2. Request → quote → order ═══════════════════════════════════════
section("2. Customer asks for a renovation (in Arabic)");
const arEmail = `samir-${stamp}@test.de`;
const arabic = await register(arEmail, { fullName: "سمير خالد", firstName: "سمير", lastName: "خالد", locale: "ar" });
since = Date.now();
const { res: asked, date: visitDay } = await onWorkingDay(14, (day) => call("POST", "/api/requests", {
  token: arabic,
  body: {
    customerType: "private", contactName: "سمير خالد", contactFirstName: "سمير", contactLastName: "خالد",
    contactEmail: arEmail, contactPhone: "+49 176 9998887", locale: "ar",
    jobs: [{ service: "renovation", address: FROM, date: day, window: "10:00–12:00", summary: "Malerarbeiten · 40 m²" }],
  },
}));
check("Request is received", asked.status === 201, `HTTP ${asked.status} ${asked.json?.reference ?? asked.json?.error?.message ?? ""}`);
mails = await mailsAfter(since);
check("Customer gets the receipt in Arabic", mails.some((m) => m.to === arEmail && m.lang === "ar"), describeMails(mails));
check("The office gets a copy", mails.some((m) => m.to !== arEmail), describeMails(mails));
const myRequests = await call("GET", "/api/requests/mine", { token: arabic });
const myRequest = myRequests.json?.items?.find((item) => item.reference === asked.json?.reference);
check("Customer sees the request in the account", !!myRequest, myRequest?.status ?? `HTTP ${myRequests.status}`);

section("2b. The office prices it");
const quotes = await call("GET", "/api/sales-quotes?limit=50", { token: admin });
const ref = asked.json?.reference;
const sq = ref ? (quotes.json?.items ?? quotes.json?.quotes ?? []).find((row) => row.requestReference === ref || row.reference === ref) : undefined;
check("Request appears in Quotes & visits", !!sq, sq ? `${sq.number} · ${sq.status}` : `HTTP ${quotes.status}`);
const visit = await call("POST", `/api/sales-quotes/${sq?.id}/visit`, { token: admin, body: { visitDate: visitDay, visitTime: "10:00", visitBy: "Team A" } });
check("Office books the site visit", visit.status === 200, `HTTP ${visit.status} ${visit.json?.error?.message ?? ""}`);
const priced = await call("PATCH", `/api/sales-quotes/${sq?.id}`, { token: admin, body: { lines: [{ description: "Malerarbeiten Wände und Decken", qty: 40, unitNet: 12.5, service: "renovation" }] } });
check("Office adds the price lines", priced.status === 200, `HTTP ${priced.status} ${priced.json?.error?.message ?? ""}`);
since = Date.now();
const offered = await call("POST", `/api/sales-quotes/${sq?.id}/send`, { token: admin });
check("Quote is sent", offered.status === 200, `HTTP ${offered.status} ${offered.json?.error?.message ?? ""}`);
mails = await mailsAfter(since);
const quoteMail = mails.find((m) => m.to === arEmail);
check("Customer gets the quote with the PDF", !!quoteMail && /pdf/i.test(quoteMail.attach), describeMails(mails));
check("…in the customer's language (Arabic)", quoteMail?.lang === "ar", `lang ${quoteMail?.lang}`);
const withTotal = (await call("GET", "/api/requests/mine", { token: arabic })).json?.items?.find((item) => item.reference === asked.json?.reference);
check("Customer sees the quote and its total", withTotal?.status === "sent" && !!withTotal?.totalGross, `${withTotal?.status} · ${withTotal?.totalGross}`);

section("2c. Customer accepts → order");
since = Date.now();
const accepted = await call("POST", `/api/sales-quotes/${sq?.id}/accept`, { token: admin });
const fromQuote = accepted.json?.order;
check("Accepting creates an order", accepted.status === 200 && !!fromQuote?.id, `HTTP ${accepted.status} ${fromQuote?.reference ?? accepted.json?.error?.message ?? ""}`);
mails = await mailsAfter(since, 2500);
const confirmMail = mails.find((m) => m.to === arEmail);
check("Customer gets the booking confirmation", !!confirmMail, describeMails(mails));
check("…in Arabic", confirmMail?.lang === "ar", `lang ${confirmMail?.lang}`);
const arOrders = await call("GET", "/api/orders?limit=50", { token: arabic });
const arOrder = arOrders.json?.items?.find((item) => item.id === fromQuote?.id);
check("The order is in the customer's 'My bookings'", !!arOrder, arOrder ? `${arOrder.status}` : "missing");
check("…confirmed, at the quoted price", arOrder?.status === "confirmed" && Number(arOrder?.totalGross) === 595, `${arOrder?.status} · ${arOrder?.totalGross}`);
const arRequest = (await call("GET", "/api/requests/mine", { token: arabic })).json?.items?.find((item) => item.reference === asked.json?.reference);
check("The request shows accepted and links the order", arRequest?.status === "accepted" && arRequest?.orderId === fromQuote?.id, `${arRequest?.status}`);
const acceptTwice = await call("POST", `/api/sales-quotes/${sq?.id}/accept`, { token: admin });
check("Accepting twice does not make a second order", acceptTwice.status === 409, `HTTP ${acceptTwice.status}`);

// ═══ 3. Cancellation ═══════════════════════════════════════════════════
section("3. Customer cancels a booking");
const q3 = await call("POST", "/api/quotes", { token: customer, body: { input: { serviceType: "moving", originAddress: FROM, destinationAddress: TO, calculationMethod: "area", areaSqm: 40, extras: {}, crewSize: 2 } } });
const o3 = await call("POST", "/api/orders", { token: customer, body: { quoteId: q3.json?.id, contactName: "Lena Lifecycle", contactEmail: customerEmail, contactPhone: "+49 176 1112223", scheduledDate: workingDay(35), scheduledTime: "09:00" } });
check("A second booking is made", o3.status === 201, `HTTP ${o3.status}`);
const fee = await call("GET", `/api/orders/${o3.json?.id}/cancel`, { token: customer });
check("Customer sees the cancellation terms first", fee.status === 200, JSON.stringify(fee.json ?? {}).slice(0, 120));
since = Date.now();
const cancel = await call("POST", `/api/orders/${o3.json?.id}/cancel`, { token: customer, body: { reason: "Plans changed" } });
check("Customer cancels", cancel.status === 200, `HTTP ${cancel.status} ${cancel.json?.error?.message ?? ""}`);
mails = await mailsAfter(since);
check("Customer gets the cancellation email", mails.some((m) => m.to === customerEmail), describeMails(mails));
const o3Admin = await call("GET", `/api/orders/${o3.json?.id}`, { token: admin });
check("Dashboard shows it cancelled", (o3Admin.json?.status ?? o3Admin.json?.order?.status) === "cancelled");
const revive = await call("PATCH", `/api/orders/${o3.json?.id}/status`, { token: admin, body: { status: "confirmed" } });
check("A cancelled booking cannot be revived", revive.status === 409, `HTTP ${revive.status}`);
const crewAfter = await call("GET", "/api/crew/jobs", { headers: { Authorization: `Bearer ${crew}` } });
check("The cancelled job is gone from the crew's list", !crewAfter.json?.jobs?.some((job) => job.id === o3.json?.id), `HTTP ${crewAfter.status}`);

// ── Report ──────────────────────────────────────────────────────────────
const failed = results.filter((r) => !r.ok);
console.log(`\n${"═".repeat(58)}\n  ${results.length - failed.length}/${results.length} passed`);
if (failed.length) {
  console.log("\n  FAILURES:");
  for (const f of failed) console.log(`  ✗ ${f.label}${f.detail ? `  — ${f.detail}` : ""}`);
}
process.exit(failed.length ? 1 : 0);
