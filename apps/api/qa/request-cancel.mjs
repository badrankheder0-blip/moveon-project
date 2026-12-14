/**
 * The customer cancels their own request in their account (e.g. a renovation
 * visit they no longer need):
 * - only while the office has not sent an offer (an offer is declined instead);
 * - only their own request;
 * - the request closes, marked as cancelled by the customer with the reason;
 * - the office finds it in the inbox, linked to the quote.
 */
import { call, check, login, register, results, workingDay } from "./lib.mjs";

console.log("A customer cancels their request");

const owner = await login(process.env.OWNER_EMAIL ?? "owner@moveongo.test", process.env.OWNER_PASSWORD ?? "OwnerPass123!");
const stamp = Date.now();
const email = `cancel-req-${stamp}@test.de`;
const token = await register(email);
const other = await register(`cancel-req-other-${stamp}@test.de`);

let res;
let ahead = 24;
do {
  const visit = workingDay(ahead);
  let pickup = workingDay(ahead + 1);
  if (pickup === visit) pickup = workingDay(ahead + 2);
  res = await call("POST", "/api/requests", {
    token,
    body: {
      customerType: "private",
      contactName: "Re Quest",
      contactFirstName: "Re",
      contactLastName: "Quest",
      contactEmail: email,
      contactPhone: "+49 176 1112223",
      locale: "de",
      jobs: [
        { service: "renovation", address: "Königsallee 1, 40212 Düsseldorf", date: visit, window: "10:00–12:00", summary: "Malerarbeiten · 30 m²" },
        { service: "disposal", address: "Oedenburgstraße 28, 58135 Hagen", date: pickup, window: "14:00–16:00", summary: "Große Möbel × 2" },
      ],
    },
  });
  ahead += 2;
} while (res.status === 409 || (res.status === 422 && /holiday|Feiertag/i.test(res.json?.error?.message ?? "")));
const reference = res.json?.reference;
check("The request is filed", res.status === 201, reference);

const quotes = (await call("GET", `/api/sales-quotes?q=${reference}`, { token: owner })).json?.quotes ?? [];
const renovation = quotes.find((q) => q.service === "renovation");
const disposal = quotes.find((q) => q.service === "disposal");
await call("PATCH", `/api/sales-quotes/${renovation?.id}`, { token: owner, body: { visitBy: "Team A" } });

const stranger = await call("POST", `/api/requests/mine/${renovation?.id}/cancel`, { token: other, body: {} });
check("Nobody else can cancel it", stranger.status === 404, `HTTP ${stranger.status}`);

const done = await call("POST", `/api/requests/mine/${renovation?.id}/cancel`, { token, body: { reason: "Wir renovieren doch selbst." } });
check("The customer cancels the renovation request, visit already booked", done.status === 204, `HTTP ${done.status} ${done.text.slice(0, 160)}`);

const mine = (await call("GET", "/api/requests/mine", { token })).json?.items ?? [];
const cancelled = mine.find((q) => q.id === renovation?.id);
check("It shows as cancelled by the customer", cancelled?.status === "declined" && Boolean(cancelled?.withdrawnAt));
check("The other job of the same request stays open", mine.find((q) => q.id === disposal?.id)?.status === "request");

const again = await call("POST", `/api/requests/mine/${renovation?.id}/cancel`, { token, body: {} });
check("A closed request cannot be cancelled twice", again.status === 409, `HTTP ${again.status}`);

const office = (await call("GET", `/api/sales-quotes?q=${reference}`, { token: owner })).json?.quotes ?? [];
const seen = office.find((q) => q.id === renovation?.id);
check("The office sees who closed it and why", Boolean(seen?.withdrawnAt) && seen?.withdrawReason === "Wir renovieren doch selbst.");

const inbox = (await call("GET", "/api/leads?kind=request_cancelled", { token: owner })).json?.leads ?? [];
const message = inbox.find((lead) => lead.data?.quoteId === renovation?.id);
check("…and gets a message in the inbox, linked to the quote", Boolean(message) && message.quote?.id === renovation?.id && message.message.includes("Wir renovieren doch selbst."), message?.message);

await call("PATCH", `/api/sales-quotes/${disposal?.id}`, { token: owner, body: { lines: [{ description: "Abholung", qty: 1, unitNet: 150, service: "disposal" }] } });
await call("POST", `/api/sales-quotes/${disposal?.id}/send`, { token: owner, body: {} });
const offered = await call("POST", `/api/requests/mine/${disposal?.id}/cancel`, { token, body: {} });
check("Once an offer is sent, the customer declines it instead", offered.status === 409, `HTTP ${offered.status}`);

const failed = results.filter((r) => !r.ok).length;
console.log(`\n${results.length - failed}/${results.length} passed`);
process.exit(failed ? 1 : 0);
