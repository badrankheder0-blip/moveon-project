// The withdrawal function (§ 356a BGB): a consumer withdraws without signing
// in, gets a confirmation of receipt with the declaration and its date and
// time, and the office sees it in the inbox and on the order.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

import { book, call, check, login, register, results } from "./lib.mjs";

const OUTBOX = new URL("../.mail-outbox/", import.meta.url).pathname;
const owner = await login(process.env.OWNER_EMAIL ?? "owner@moveongo.test", process.env.OWNER_PASSWORD ?? "OwnerPass123!");
const stamp = Date.now();

function latestMailTo(address) {
  const files = readdirSync(OUTBOX)
    .filter((f) => f.endsWith(".html"))
    .map((f) => ({ f, t: statSync(join(OUTBOX, f)).mtimeMs }))
    .sort((a, b) => b.t - a.t)
    .slice(0, 40);
  for (const { f } of files) {
    const html = readFileSync(join(OUTBOX, f), "utf8");
    if (html.includes(address)) return html;
  }
  return null;
}

console.log("Withdrawal function");

const email = `withdraw-${stamp}@test.de`;
const token = await register(email);
const { order } = await book(token, email, { ahead: 50 });
const reference = order?.json?.reference;
// The confirmation the office's yes sends goes out first.
await new Promise((r) => setTimeout(r, 2500));
check("A customer books", Boolean(reference), `HTTP ${order?.status}`);

const sent = await call("POST", "/api/leads/withdrawal", { body: { name: "QA Kunde", contract: reference.toLowerCase(), email, locale: "de" } });
check("The withdrawal is accepted without signing in", sent.status === 201 && Boolean(sent.json?.received), `HTTP ${sent.status}`);

await new Promise((r) => setTimeout(r, 800));
const mail = latestMailTo(email);
check("The confirmation of receipt names the contract", Boolean(mail?.includes("Eingangsbestätigung") && mail.includes(reference.toLowerCase())));
check("…and the date and time of receipt", Boolean(mail?.includes(sent.json?.received ?? "§")));

const inbox = (await call("GET", "/api/leads?kind=withdrawal", { token: owner })).json?.leads ?? [];
const lead = inbox.find((row) => row.email === email);
check("The office sees it in the inbox, matched to the booking", lead?.data?.matched === reference, JSON.stringify(lead?.data ?? null));

const onOrder = (await call("GET", `/api/orders/${order.json.id}/withdrawals`, { token: owner })).json?.withdrawals ?? [];
check("…and on the order", onOrder.length === 1 && onOrder[0].name === "QA Kunde");

const stranger = await call("POST", "/api/leads/withdrawal", { body: { name: "Someone Else", contract: reference, email: `other-${stamp}@test.de`, locale: "de" } });
const strangerLead = ((await call("GET", "/api/leads?kind=withdrawal", { token: owner })).json?.leads ?? []).find((row) => row.email === `other-${stamp}@test.de`);
check("A wrong email gets the same answer but is not matched", stranger.status === 201 && strangerLead && !strangerLead.data?.matched);

const missing = await call("POST", "/api/leads/withdrawal", { body: { name: "QA", contract: reference, locale: "de" } });
check("An email for the confirmation is required", missing.status === 422 || missing.status === 400, `HTTP ${missing.status}`);

const failed = results.filter((r) => !r.ok).length;
console.log(`\n${results.length - failed}/${results.length} passed`);
process.exit(failed ? 1 : 0);
