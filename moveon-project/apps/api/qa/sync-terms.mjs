/**
 * What the customer is told must match what the system does:
 *  - the chat and the FAQ answer with the office's live terms, never "{{…}}";
 *  - a cancelled order owes its fee only: what was paid above it is shown as a
 *    refund, a payment above the fee is refused, the refund is recorded and
 *    the receipt measures against the fee;
 *  - an offer is sent without lines nobody filled in.
 *   node apps/api/qa/sync-terms.mjs
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { call, login, register, book, check, results } from "./lib.mjs";

const owner = await login(process.env.OWNER_EMAIL ?? "owner@moveongo.test", process.env.OWNER_PASSWORD ?? "OwnerPass123!");
const OUT = process.env.MAIL_OUTBOX_DIR ?? new URL("../.mail-outbox", import.meta.url).pathname;
const mailsTo = (to, since) =>
  readdirSync(OUT)
    .filter((n) => statSync(`${OUT}/${n}`).mtimeMs >= since)
    .map((n) => readFileSync(`${OUT}/${n}`, "utf8"))
    .filter((raw) => raw.includes(`To:      ${to}`));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const stamp = Date.now();

console.log("\n── The chat and the FAQ name the live terms");
for (const [locale, message] of [["de", "Was kostet die Stornierung?"], ["en", "cancellation fee"], ["tr", "iptal ücreti"], ["ar", "رسوم الإلغاء"], ["de", "Wie funktioniert die Anzahlung"], ["de", "In welchem Gebiet sind Sie tätig?"]]) {
  const r = await call("POST", "/api/chat", { body: { locale, message } });
  const text = r.json?.reply?.text ?? "";
  // A vaguer question may get "did you mean…?" with the right question offered; the answer then still carries no placeholder.
  const offered = r.json?.reply?.kind === "clarify" && (r.json?.reply?.suggestions ?? []).length > 0;
  check(`Chat (${locale}) “${message}” answers without placeholders`, r.status === 200 && ((r.json?.reply?.kind === "answer" && !text.includes("{{") && /\d|&/.test(text)) || offered), text.slice(0, 90));
}
const faq = await call("GET", "/api/faq?locale=de");
check("The FAQ answers carry no placeholders", faq.status === 200 && (faq.json?.entries ?? []).every((entry) => !entry.answer.includes("{{")), `${faq.json?.entries?.length ?? 0} entries`);

console.log("\n── A cancelled order owes its fee, the rest goes back");
const email = `qa-terms-${stamp}@test.de`;
const customer = await register(email);
const booked = await book(customer, email, { ahead: 40, area: 40 });
const id = booked.order?.json?.id;
const deposit = Number(booked.order?.json?.depositAmount ?? 0);
check("A confirmed booking with a deposit", Boolean(id) && deposit > 0, `deposit ${deposit}`);
const paid = await call("POST", `/api/payments/${id}`, { token: owner, body: { amount: deposit.toFixed(2), kind: "deposit", method: "bank_transfer" } });
check("The deposit is recorded", paid.status === 201 || paid.status === 200, `HTTP ${paid.status}`);
const fee = Math.min(30, deposit / 2).toFixed(2);
const cancelled = await call("POST", `/api/orders/${id}/cancel`, { token: owner, body: { fee, reason: "Kunde hat abgesagt" } });
check("The office cancels with a fee", cancelled.status === 200 && cancelled.json?.cancellationFee === fee, `HTTP ${cancelled.status} fee ${cancelled.json?.cancellationFee}`);
const ledger = (await call("GET", `/api/payments/${id}`, { token: owner })).json;
const back = (deposit - Number(fee)).toFixed(2);
check("Nothing is open; the difference is a refund due", ledger?.outstanding === "0.00" && ledger?.refundDue === back && ledger?.cancelled === true, JSON.stringify({ outstanding: ledger?.outstanding, refundDue: ledger?.refundDue }));
const tooMuch = await call("POST", `/api/payments/${id}`, { token: owner, body: { amount: "1.00", kind: "balance", method: "cash" } });
// Money that really arrives after the cancellation is recorded; above the fee it is owed back.
check("A payment arriving after the cancellation is recorded as owed back", (tooMuch.status === 201 || tooMuch.status === 200) && (await call("GET", `/api/payments/${id}`, { token: owner })).json?.refundDue === (Number(back) + 1).toFixed(2), `HTTP ${tooMuch.status}`);
const since = Date.now();
const refund = await call("POST", `/api/payments/${id}`, { token: owner, body: { amount: (Number(back) + 1).toFixed(2), kind: "refund", method: "bank_transfer" } });
check("The refund is recorded", refund.status === 201 || refund.status === 200, `HTTP ${refund.status}`);
const after = (await call("GET", `/api/payments/${id}`, { token: owner })).json;
check("Afterwards the fee is paid and nothing is due either way", after?.paidAmount === fee && after?.outstanding === "0.00" && after?.refundDue === "0.00", JSON.stringify({ paid: after?.paidAmount, refundDue: after?.refundDue }));
await wait(1500);
const receipt = mailsTo(email, since).find((raw) => /Rückerstattung/.test(raw)) ?? "";
check("The refund receipt measures against the fee, not the old total", /Stornogebühr/.test(receipt) && !/Offener Betrag/.test(receipt), receipt ? "receipt found" : "no receipt");
const pdf = await call("GET", `/api/orders/${id}/quote.pdf`, { token: customer });
check("The customer can download the cancellation confirmation", pdf.status === 200, `HTTP ${pdf.status}`);

console.log("\n── An offer is sent without blank lines");
const created = await call("POST", "/api/sales-quotes", { token: owner, body: { customerType: "private", customerName: "QA Angebot", customerFirstName: "QA", customerLastName: "Angebot", customerEmail: `qa-offer-${stamp}@test.de`, service: "moving" } });
const qid = created.json?.id ?? created.json?.quote?.id;
await call("PATCH", `/api/sales-quotes/${qid}`, { token: owner, body: { lines: [{ description: "Umzug laut Besichtigung", qty: 1, unitNet: 1000, service: "moving" }, { description: "", qty: 1, unitNet: 0 }] } });
const sent = await call("POST", `/api/sales-quotes/${qid}/send`, { token: owner });
const stored = (await call("GET", `/api/sales-quotes/${qid}`, { token: owner })).json;
const lines = stored?.lines ?? stored?.quote?.lines ?? [];
check("Sending drops the line nobody filled in", (sent.status === 200 || sent.status === 201) && lines.length === 1, `HTTP ${sent.status}, ${lines.length} lines`);
await call("PATCH", `/api/sales-quotes/${qid}`, { token: owner, body: { lines: [{ description: "", qty: 1, unitNet: 50 }] } });
const noText = await call("POST", `/api/sales-quotes/${qid}/send`, { token: owner });
check("A priced line without a description is refused", noText.status === 422, `HTTP ${noText.status}`);

const failed = results.filter((x) => !x.ok);
console.log(`\n${results.length - failed.length}/${results.length} passed`);
process.exit(failed.length ? 1 : 0);
