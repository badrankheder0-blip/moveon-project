// A booking of several services in one go: each service keeps its own
// confirmation, and one overview email with a PDF asks for one deposit for
// all of them under the booking's reference. The office books that one
// transfer once and it is split across the services.
import { readdirSync, readFileSync, statSync } from "node:fs";

import { API, call, check, FROM, login, register, results, TO, workingDay } from "./lib.mjs";

const OUTBOX = new URL("../.mail-outbox/", import.meta.url);
const outbox = () => {
  try {
    return readdirSync(OUTBOX).map((name) => ({ name, at: statSync(new URL(name, OUTBOX)).mtimeMs }));
  } catch {
    return [];
  }
};
const mailsTo = (email, since) => outbox().filter((file) => file.at >= since).map((file) => readFileSync(new URL(file.name, OUTBOX), "utf8")).filter((text) => text.includes(email));

console.log("Booking several services together");

const owner = await login(process.env.OWNER_EMAIL ?? "owner@moveongo.test", process.env.OWNER_PASSWORD ?? "OwnerPass123!");
const email = `bundle-${Date.now()}@test.de`;
const token = await register(email);
const started = Date.now();
const day = workingDay(50);

const bundle = await call("POST", "/api/orders/bundles", { token, body: {} });
check("A booking of several services is opened", bundle.status === 201 && /^SB-\d{4}-\d{6}$/.test(bundle.json?.reference ?? ""), bundle.json?.reference);

const inputs = [
  { serviceType: "moving", originAddress: FROM, destinationAddress: TO, calculationMethod: "area", areaSqm: 40, extras: {}, crewSize: 2, secondVan: true },
  { serviceType: "cleaning", originAddress: TO, calculationMethod: "area", areaSqm: 70, windows: { standard: 6, patio: 1 }, extras: {}, crewSize: 2, scheduledDate: day },
  { serviceType: "disposal", originAddress: FROM, calculationMethod: "items", disposalCounts: { largeFurniture: 1 }, extras: {}, crewSize: 2, scheduledDate: day },
];
const orders = [];
for (const [index, input] of inputs.entries()) {
  const quote = await call("POST", "/api/quotes", { token, body: { input } });
  const order = await call("POST", "/api/orders", {
    token,
    body: { quoteId: quote.json?.id, contactName: "QA Kunde", contactFirstName: "QA", contactLastName: "Kunde", contactEmail: email, contactPhone: "+49 176 1234567", scheduledDate: workingDay(50 + index), scheduledTime: "09:00", bundleId: bundle.json.id },
  });
  orders.push(order.json);
  if (order.status !== 201) console.log("   ", input.serviceType, quote.status, order.status, order.text.slice(0, 200));
}
check("Each service is booked as its own order", orders.every((order) => order?.id), orders.map((order) => order?.reference).join(", "));

const movePath = `/api/orders/${orders[0]?.id}`;
const move = (await call("GET", movePath, { token: owner })).json;
check("The office sees the second van requested in the planner", move?.extraServices?.secondVan === true);
await call("PATCH", movePath, { token: owner, body: { answers: { "addons.secondVan": "no" } } });
const revised = (await call("GET", movePath, { token })).json;
check("Removing the second van updates the customer's order without changing the price", revised?.extraServices?.secondVan === false && revised.totalGross === move?.totalGross);

const stranger = await register(`bundle-other-${Date.now()}@test.de`);
const foreignQuote = await call("POST", "/api/quotes", { token: stranger, body: { input: inputs[0] } });
const foreign = await call("POST", "/api/orders", {
  token: stranger,
  body: { quoteId: foreignQuote.json?.id, contactName: "QA Fremd", contactEmail: "x@test.de", contactPhone: "+49 176 1234567", scheduledDate: workingDay(60), scheduledTime: "09:00", bundleId: bundle.json.id },
});
check("Nobody can add a service to someone else's booking", foreign.status === 404, `HTTP ${foreign.status}`);

const send = await call("POST", `/api/orders/bundles/${bundle.json.id}/send`, { token, body: {} });
await new Promise((resolve) => setTimeout(resolve, 3000));
check("While the office has not confirmed, no overview and no payment details go out", send.status === 202 && !mailsTo(email, started).some((text) => text.includes("– Gesamtübersicht") || text.includes("IBAN")));

// The office confirms each service; the last confirmation sends the overview.
for (const order of orders) await call("PATCH", `/api/orders/${order.id}/status`, { token: owner, body: { status: "confirmed" } });
await new Promise((resolve) => setTimeout(resolve, 7000));

const mails = mailsTo(email, started);
const overview = mails.filter((text) => text.includes(`Ihre Buchung ${bundle.json.reference} – Gesamtübersicht`));
check("One overview email goes out", overview.length === 1, `${overview.length} of ${mails.length} emails`);
check("It attaches the overview PDF", overview[0]?.includes(`Buchungsuebersicht-${bundle.json.reference}.pdf`) ?? false);
const confirmations = mails.filter((text) => text.includes(`Teil Ihrer Buchung ${bundle.json.reference}`) && !text.includes("IBAN"));
check("Each service's own confirmation points to it instead of asking for its own transfer", confirmations.length >= orders.length, `${confirmations.length}`);

const again = await call("POST", `/api/orders/bundles/${bundle.json.id}/send`, { token, body: {} });
await new Promise((resolve) => setTimeout(resolve, 3000));
check("Asking twice sends it once", again.status === 202 && mailsTo(email, started).filter((text) => text.includes("auf einen Blick")).length === 1);

const pdf = await fetch(`${API}/api/orders/bundles/${bundle.json.id}/overview.pdf`, { headers: { Authorization: `Bearer ${token}`, Origin: "http://localhost:3200" } });
const bytes = Buffer.from(await pdf.arrayBuffer());
check("The customer can download the overview", pdf.status === 200 && bytes.subarray(0, 4).toString() === "%PDF", `HTTP ${pdf.status}`);
const strangerPdf = await call("GET", `/api/orders/bundles/${bundle.json.id}/overview.pdf`, { token: stranger });
check("…and nobody else", strangerPdf.status === 404);

const detail = (await call("GET", `/api/orders/${orders[0].id}`, { token: owner })).json;
const shared = detail?.bundle;
check("The order page shows the booking it belongs to", shared?.reference === bundle.json.reference && shared.orders.length === 3);
const deposit = Number(shared?.depositDue ?? 0);
check("One deposit for all services", deposit > 0 && Math.abs(deposit - shared.orders.reduce((sum, order) => sum + (order.status === "quoted" ? 0 : Number(order.depositAmount)), 0)) < 0.01, `${deposit}`);

const pay = await call("POST", `/api/payments/bundles/${bundle.json.id}`, { token: owner, body: { amount: deposit.toFixed(2), method: "bank_transfer" } });
check("The office books the one transfer once", pay.status === 201, `HTTP ${pay.status} ${pay.text.slice(0, 160)}`);
const after = (await call("GET", `/api/orders/bundles/${bundle.json.id}`, { token: owner })).json;
check("It is split across each service's deposit", Number(after?.depositDue) === 0 && after.orders.filter((order) => order.status !== "quoted").every((order) => Number(order.paidAmount) === Number(order.depositAmount)), JSON.stringify(after?.orders?.map((order) => [order.reference, order.depositAmount, order.paidAmount])));
const over = await call("POST", `/api/payments/bundles/${bundle.json.id}`, { token: owner, body: { amount: "999999.00", method: "bank_transfer" } });
check("More than the booking owes is refused", over.status === 422, `HTTP ${over.status}`);
const receipts = mailsTo(email, started).filter((text) => text.includes(bundle.json.reference) && /Zahlung|Anzahlung erhalten|payment/i.test(text) && !text.includes("auf einen Blick"));
check("One receipt for the one transfer", receipts.length >= 1);

const failed = results.filter((r) => !r.ok).length;
console.log(`\n${results.length - failed}/${results.length} passed`);
process.exit(failed ? 1 : 0);
