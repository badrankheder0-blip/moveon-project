// Online payment: a signed Stripe webhook books the deposit once, sends the
// receipt, and an unsigned, replayed, foreign or repeated one books nothing —
// also ten identical deliveries at once. SEPA: an unpaid session waits, a
// returned debit books nothing, the late success is booked. (Opening the
// Checkout page and 3-D Secure need Stripe itself and are not run here.)
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";

import { API, book, call, check, login, register, results } from "./lib.mjs";

const config = await (await fetch(`${API}/api/payments/online/config`)).json();
if (!config.enabled) {
  console.log("Online payment\n  – skipped: STRIPE_SECRET_KEY / STRIPE_WEBHOOK_SECRET not set");
  process.exit(0);
}

const require = createRequire(import.meta.url);
const Stripe = require("stripe");
const rootEnv = readFileSync(new URL("../../../.env", import.meta.url), "utf8");
const secret = process.env.STRIPE_WEBHOOK_SECRET ?? rootEnv.match(/^STRIPE_WEBHOOK_SECRET=([^\r\n]+)/m)?.[1];
const stripe = new Stripe("sk_test_signing_only");

const owner = await login(process.env.OWNER_EMAIL ?? "owner@moveongo.test", process.env.OWNER_PASSWORD ?? "OwnerPass123!");

console.log("Online payment");

const email = `online-${Date.now()}@test.de`;
const token = await register(email);
const { order } = await book(token, email, { ahead: 63 });
const detail = (await call("GET", `/api/orders/${order.json.id}`, { token: owner })).json;
const placed = detail?.order ?? detail;
const deposit = Number(placed?.depositAmount ?? 0) > 0 ? placed.depositAmount : placed?.totalGross;
check("A booking to pay", Boolean(deposit), JSON.stringify({ deposit }));

const session = {
  id: `cs_test_${Date.now()}`,
  object: "checkout.session",
  payment_status: "paid",
  metadata: { charges: JSON.stringify([{ id: order.json.id, amount: deposit, kind: Number(placed?.depositAmount ?? 0) > 0 ? "deposit" : "balance" }]) },
};
const payload = JSON.stringify({ id: `evt_${Date.now()}`, object: "event", type: "checkout.session.completed", data: { object: session } });
const signed = (body) => ({ "content-type": "application/json", "stripe-signature": stripe.webhooks.generateTestHeaderString({ payload: body, secret }) });

const forged = await fetch(`${API}/api/payments/online/webhook`, { method: "POST", headers: { "content-type": "application/json", "stripe-signature": "t=1,v1=forged" }, body: payload });
check("An unsigned webhook is refused", forged.status === 400, `HTTP ${forged.status}`);

const first = await fetch(`${API}/api/payments/online/webhook`, { method: "POST", headers: signed(payload), body: payload });
const paid = (await call("GET", `/api/payments/${order.json.id}`, { token: owner })).json;
const entries = paid?.ledger ?? [];
check("Stripe's signed webhook books the payment", first.status === 200 && entries.some((e) => e.method === "online" && Number(e.amount) === Number(deposit)), JSON.stringify(entries).slice(0, 200));

const again = await fetch(`${API}/api/payments/online/webhook`, { method: "POST", headers: signed(payload), body: payload });
const after = (await call("GET", `/api/payments/${order.json.id}`, { token: owner })).json;
check("A repeated webhook books nothing twice", again.status === 200 && (after?.ledger ?? []).filter((e) => e.method === "online").length === 1);

// Everything below is about Stripe's delivery behaviour, run against the
// webhook with locally signed events (no call to Stripe itself).
const hook = (body, headers = signed(body)) => fetch(`${API}/api/payments/online/webhook`, { method: "POST", headers, body });
const onlineEntries = async (orderId) => ((await call("GET", `/api/payments/${orderId}`, { token: owner })).json?.ledger ?? []).filter((e) => e.method === "online");
const eventFor = (orderId, amount, kind, { type = "checkout.session.completed", status = "paid" } = {}) => JSON.stringify({
  id: `evt_${Date.now()}_${Math.random().toString(36).slice(2)}`,
  object: "event",
  type,
  data: { object: { id: `cs_test_${Date.now()}_${Math.random().toString(36).slice(2)}`, object: "checkout.session", payment_status: status, metadata: { charges: JSON.stringify([{ id: orderId, amount, kind }]) } } },
});

const email2 = `online2-${Date.now()}@test.de`;
const token2 = await register(email2);
const { order: order2 } = await book(token2, email2, { ahead: 64 });
const amount2 = "50.00";

// Stripe retries in parallel too: ten deliveries of one event at once.
const burst = eventFor(order2.json.id, amount2, "deposit");
const codes = await Promise.all(Array.from({ length: 10 }, () => hook(burst).then((r) => r.status)));
check("Ten simultaneous deliveries of one event book it once", codes.every((c) => c === 200) && (await onlineEntries(order2.json.id)).length === 1, JSON.stringify(codes));

// SEPA debit: the session completes before the money arrives.
const pending = eventFor(order2.json.id, "20.00", "balance", { status: "unpaid" });
const pendingRes = await hook(pending);
check("A completed but unpaid session (SEPA pending) books nothing", pendingRes.status === 200 && (await onlineEntries(order2.json.id)).length === 1);

const failedDebit = eventFor(order2.json.id, "20.00", "balance", { type: "checkout.session.async_payment_failed", status: "unpaid" });
const failedRes = await hook(failedDebit);
check("A returned debit (async_payment_failed) books nothing", failedRes.status === 200 && (await onlineEntries(order2.json.id)).length === 1);

const lateMoney = eventFor(order2.json.id, "20.00", "balance", { type: "checkout.session.async_payment_succeeded" });
const lateRes = await hook(lateMoney);
check("The debit arriving later (async_payment_succeeded) is booked", lateRes.status === 200 && (await onlineEntries(order2.json.id)).length === 2);

const unknown = JSON.stringify({ id: `evt_${Date.now()}`, object: "event", type: "customer.created", data: { object: { id: "cus_x", object: "customer" } } });
const unknownRes = await hook(unknown);
check("An event the site does not use is acknowledged and ignored", unknownRes.status === 200 && (await onlineEntries(order2.json.id)).length === 2);

// A captured request replayed later: Stripe's signature carries its time.
const old = eventFor(order2.json.id, "1.00", "balance");
const oldHeader = stripe.webhooks.generateTestHeaderString({ payload: old, secret, timestamp: Math.floor(Date.now() / 1000) - 3600 });
const replay = await hook(old, { "content-type": "application/json", "stripe-signature": oldHeader });
check("A webhook signed an hour ago (replayed) is refused", replay.status === 400 && (await onlineEntries(order2.json.id)).length === 2, `HTTP ${replay.status}`);

const wrongSecret = eventFor(order2.json.id, "1.00", "balance");
const wrongHeader = stripe.webhooks.generateTestHeaderString({ payload: wrongSecret, secret: "whsec_someone_else" });
const wrong = await hook(wrongSecret, { "content-type": "application/json", "stripe-signature": wrongHeader });
check("A webhook signed with another account's secret is refused", wrong.status === 400, `HTTP ${wrong.status}`);

const stranger = await register(`other-${Date.now()}@test.de`);
const foreign = await call("POST", "/api/payments/online/checkout", { token: stranger, body: { orderIds: [order.json.id] } });
check("Nobody can open a payment for someone else's booking", foreign.status === 404, `HTTP ${foreign.status}`);

const failed = results.filter((r) => !r.ok).length;
console.log(`\n${results.length - failed}/${results.length} passed`);
process.exit(failed ? 1 : 0);
