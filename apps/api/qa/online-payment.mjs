// Online payment: a signed Stripe webhook books the deposit once, sends the
// receipt, and an unsigned or repeated one books nothing. (Opening the
// Checkout page needs Stripe itself and is not run here.)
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

const stranger = await register(`other-${Date.now()}@test.de`);
const foreign = await call("POST", "/api/payments/online/checkout", { token: stranger, body: { orderIds: [order.json.id] } });
check("Nobody can open a payment for someone else's booking", foreign.status === 404, `HTTP ${foreign.status}`);

const failed = results.filter((r) => !r.ok).length;
console.log(`\n${results.length - failed}/${results.length} passed`);
process.exit(failed ? 1 : 0);
