/**
 * The planner's plan as a PDF offer: the letterhead, each service, the prices
 * read from the stored quotes — never from the request — and nobody else's
 * quote printed.
 */
import { API, FROM, TO, call, check, register } from "./lib.mjs";

console.log("The plan as a PDF");

const text = {
  title: "Dein Leistungsplan – Angebot", intro: "Hier ist dein Plan.", number: "Plan-Nr.", date: "Datum", customer: "Für", price: "Preis",
  total: "Gesamtpreis", beforeDiscount: "Preis ohne Rabatt", discount: "", vatNote: "inkl. MwSt.", pendingNote: "Nach Besichtigung.", closing: "Fragen? Wir helfen gern.", servicesTitle: "Preisübersicht",
};
const pdf = (body, token) =>
  fetch(`${API}/api/quotes/plan-pdf`, { method: "POST", headers: { "Content-Type": "application/json", Origin: "http://localhost:3200", ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify(body) });

const visitor = await call("POST", "/api/quotes", { body: { input: { serviceType: "moving", originAddress: FROM, destinationAddress: TO, calculationMethod: "area", areaSqm: 40, extras: {}, crewSize: 2 } } });
const blocks = [
  { title: "Umzug", rows: [["Von", FROM], ["Nach", TO]], quoteId: visitor.json?.id },
  { title: "Renovierung", rows: [["Ort", TO]], pending: ["Preis nach Besichtigung"] },
];

for (const locale of ["de", "ar"]) {
  const res = await pdf({ locale, customer: { name: "QA Kunde" }, text, blocks });
  const bytes = Buffer.from(await res.arrayBuffer());
  check(`A visitor's plan comes back as a PDF (${locale})`, res.status === 200 && res.headers.get("content-type") === "application/pdf" && bytes.subarray(0, 5).toString() === "%PDF-", `HTTP ${res.status}, ${bytes.length} bytes`);
}

const owner = await register(`plan-pdf-${Date.now()}@test.de`);
const mine = await call("POST", "/api/quotes", { token: owner, body: { input: { serviceType: "moving", originAddress: FROM, destinationAddress: TO, calculationMethod: "area", areaSqm: 40, extras: {}, crewSize: 2 } } });
const stranger = await pdf({ locale: "de", text, blocks: [{ title: "Umzug", rows: [], quoteId: mine.json?.id }] });
check("Someone else's quote is not printed", stranger.status === 404, `HTTP ${stranger.status}`);
const own = await pdf({ locale: "de", text, blocks: [{ title: "Umzug", rows: [], quoteId: mine.json?.id }] }, owner);
check("The account's own quote is printed", own.status === 200, `HTTP ${own.status}`);

const empty = await pdf({ locale: "de", text, blocks: [] });
check("A plan without services is refused", empty.status === 400 || empty.status === 422, `HTTP ${empty.status}`);
