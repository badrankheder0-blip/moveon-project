/**
 * The features of the last round, end to end through the API:
 * - a clearance priced at once by kind (all-inclusive, with its minimum);
 * - a moving clean does not charge windows on top;
 * - customer photos: on their own order (not someone else's, photos only),
 *   and on a request sent without an account (with the key it came back with);
 * - the crew's job day: checklist, photo, signature, damage → a case; the
 *   office sees it;
 * - marking an invoice paid sends the receipt for the rest.
 */
import { readdirSync, readFileSync, statSync } from "node:fs";

import { API, call, login, register, book, check, workingDay } from "./lib.mjs";

const owner = await login(process.env.OWNER_EMAIL ?? "owner@moveongo.test", process.env.OWNER_PASSWORD ?? "OwnerPass123!");
const stamp = Date.now();

// A tiny valid JPEG (1×1) and a PNG signature with some ink.
const JPEG = Buffer.from("/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=", "base64");
const PNG = "data:image/png;base64," + Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(400, 7)]).toString("base64");

async function upload(path, bytes, name, headers = {}) {
  const form = new FormData();
  form.append("file", new Blob([bytes]), name);
  const response = await fetch(`${API}${path}`, { method: "POST", body: form, headers });
  return response.status;
}

// ── Prices ────────────────────────────────────────────────────────────────
const day = workingDay(16);
const clearance = await call("POST", "/api/quotes", {
  body: { input: { serviceType: "disposal", originAddress: "Oedenburgstraße 28, 58135 Hagen", calculationMethod: "items", disposalCounts: { largeFurniture: 1 }, extras: {}, crewSize: 2, scheduledDate: day } },
});
const lines = clearance.json?.breakdown?.lines ?? [];
check("A clearance is priced at once, by kind", clearance.status === 201 && lines.some((l) => l.key === "line.disposal_largeFurniture"), `HTTP ${clearance.status} ${JSON.stringify(lines.map((l) => l.key))}`);
check("…and topped up to its minimum order", lines.some((l) => l.key === "line.minimum_order_value"), lines.map((l) => `${l.key} ${l.amount}`).join(", "));

const clean = await call("POST", "/api/quotes", {
  body: { input: { serviceType: "cleaning", originAddress: "Königsallee 1, 40212 Düsseldorf", calculationMethod: "area", areaSqm: 70, windows: { standard: 6, patio: 1 }, extras: {}, crewSize: 2, scheduledDate: day } },
});
check("A moving clean charges no windows on top", clean.status === 201 && !(clean.json?.breakdown?.lines ?? []).some((l) => l.key.startsWith("line.windows_")), JSON.stringify((clean.json?.breakdown?.lines ?? []).map((l) => l.key)));

const kinds = await call("POST", "/api/quotes", {
  body: { input: { serviceType: "cleaning", originAddress: "Königsallee 1, 40212 Düsseldorf", calculationMethod: "area", windows: { small: 2, single: 1, muntin: 1, glassDoor: 1, shop: 1, conservatory: 1 }, extras: {}, crewSize: 2, scheduledDate: day } },
});
const kindKeys = (kinds.json?.breakdown?.lines ?? []).map((l) => l.key);
check(
  "Windows alone: every kind with a rate is priced, shop window and conservatory are left for the team",
  kinds.status === 201 && ["line.windows_small", "line.windows_single", "line.windows_muntin", "line.windows_glassDoor"].every((key) => kindKeys.includes(key)) && !kindKeys.includes("line.windows_shop") && !kindKeys.includes("line.windows_conservatory"),
  `HTTP ${kinds.status} ${JSON.stringify(kindKeys)}`,
);
const unknownKind = await call("POST", "/api/quotes", {
  body: { input: { serviceType: "cleaning", originAddress: "Königsallee 1, 40212 Düsseldorf", calculationMethod: "area", windows: { igloo: 2 }, extras: {}, crewSize: 2, scheduledDate: day } },
});
check("A quote with only an unknown kind of window is refused", unknownKind.status === 422 || unknownKind.status === 400, `HTTP ${unknownKind.status}`);

// ── Customer photos ───────────────────────────────────────────────────────
const email = `photos-${stamp}@test.de`;
const token = await register(email);
const stranger = await register(`photos-other-${stamp}@test.de`);
const { order } = await book(token, email, { area: 44, ahead: 24 });
const orderId = order?.json?.id;
check("The customer's booking for the photo checks", Boolean(orderId), `HTTP ${order?.status}`);
check("The customer adds a photo to their booking", (await upload(`/api/orders/${orderId}/photos`, JPEG, "zimmer.jpg", { authorization: `Bearer ${token}` })) === 201);
check("Another customer cannot", (await upload(`/api/orders/${orderId}/photos`, JPEG, "x.jpg", { authorization: `Bearer ${stranger}` })) === 404);
check("Only photos are taken", (await upload(`/api/orders/${orderId}/photos`, Buffer.from("%PDF-1.4 hello"), "x.pdf", { authorization: `Bearer ${token}` })) === 422);
const files = (await call("GET", `/api/orders/${orderId}/records`, { token: owner })).json;
check("The office sees it under the order's files, from the customer", (files?.files ?? []).some((f) => f.uploaderName === "Kunde" && f.contentType === "image/jpeg"), JSON.stringify((files?.files ?? []).map((f) => f.uploaderName)));

let request;
let ahead = 30;
do {
  request = await call("POST", "/api/requests", {
    body: { customerType: "private", contactName: "Anna Nonym", contactFirstName: "Anna", contactLastName: "Nonym", contactEmail: `anon-${stamp}@test.de`, contactPhone: "+49 170 1112223", locale: "de", jobs: [{ service: "renovation", address: "Schildergasse 5, 50667 Köln", date: workingDay(ahead), window: "10:00–12:00", summary: "Malerarbeiten · 20 m²" }] },
  });
  ahead += 2;
} while (request.status === 409 || (request.status === 422 && /holiday|Feiertag/i.test(request.json?.error?.message ?? "")));
const quoteId = request.json?.quotes?.[0]?.id;
check("A request without an account comes back with its quote and a photo key", request.status === 201 && quoteId && request.json?.photoKey, `HTTP ${request.status}`);
check("…which adds a photo to it", (await upload(`/api/requests/mine/${quoteId}/photos`, JPEG, "wand.jpg", { "x-photo-key": request.json?.photoKey })) === 201);
check("…and a wrong key does not", (await upload(`/api/requests/mine/${quoteId}/photos`, JPEG, "wand.jpg", { "x-photo-key": "wrong-key-wrong-key-wrong-key-00" })) === 404);
const quote = (await call("GET", `/api/sales-quotes/${quoteId}`, { token: owner })).json?.quote;
check("The office sees it on the quote as the customer's photo", (quote?.files ?? []).some((f) => f.kind === "photo"), JSON.stringify((quote?.files ?? []).map((f) => f.kind)));

// ── The crew's job day ────────────────────────────────────────────────────
const detail = (await call("GET", `/api/orders/${orderId}`, { token: owner })).json;
const teamId = detail?.team?.id ?? detail?.teamId;
const hired = await call("POST", "/api/crew/employees", { token: owner, body: { fullName: `Test Crew ${stamp}`, role: "team_lead", teamId, status: "available" } });
const pin = hired.json?.pin;
check("A team member with a PIN on the booking's team", hired.status === 201 && Boolean(pin) && Boolean(teamId), `HTTP ${hired.status}`);
const crewLogin = await call("POST", "/api/crew/login", { body: { pin } });
const crew = crewLogin.json?.crewToken;
const crewHeaders = { authorization: `Bearer ${crew}` };
const crewCall = (method, path, body) => fetch(`${API}/api/crew${path}`, { method, headers: { ...crewHeaders, "content-type": "application/json" }, ...(body ? { body: JSON.stringify(body) } : {}) }).then(async (r) => ({ status: r.status, json: await r.json().catch(() => null) }));

const early = await crewCall("POST", `/jobs/${orderId}/checklist`, { key: "arrive", done: true });
if (early.status === 409) await crewCall("POST", `/jobs/${orderId}/decision`, { decision: "accepted" });
const ticked = await crewCall("POST", `/jobs/${orderId}/checklist`, { key: "arrive", done: true });
check("The team ticks off a step", ticked.status === 200 && ticked.json?.checklist?.find((s) => s.key === "arrive")?.done === true, `HTTP ${ticked.status}`);
check("…and a step of another service is refused", (await crewCall("POST", `/jobs/${orderId}/checklist`, { key: "kitchen", done: true })).status === 422);
check("The team adds a photo", (await upload(`/api/crew/jobs/${orderId}/photos`, JPEG, "tag.jpg", crewHeaders)) === 201);
const signed = await crewCall("POST", `/jobs/${orderId}/signature`, { name: "Kunde Test", image: PNG });
check("The customer signs on the phone", signed.status === 201 && signed.json?.signature?.name === "Kunde Test", `HTTP ${signed.status}`);
check("A signature that is not a PNG is refused", (await crewCall("POST", `/jobs/${orderId}/signature`, { name: "X Y", image: "data:image/png;base64,AAAA" })).status === 422);
const damage = await crewCall("POST", `/jobs/${orderId}/damage`, { item: "Spiegel im Flur", description: "Ecke abgeplatzt." });
check("The team reports damage: a case from the team", damage.status === 201 && Boolean(damage.json?.claimId), `HTTP ${damage.status}`);
const office = (await call("GET", `/api/orders/${orderId}/job-day`, { token: owner })).json;
check("The office sees the step and the signature", office?.checklist?.find((s) => s.key === "arrive")?.done === true && office?.signature?.name === "Kunde Test");
const sig = await fetch(`${API}/api/orders/${orderId}/signature`, { headers: { authorization: `Bearer ${owner}` } });
check("…and the signature image", sig.status === 200 && sig.headers.get("content-type") === "image/png");
const otherCrew = await call("POST", "/api/crew/login", { body: { pin: "000000" } });
check("A wrong PIN does not get in", otherCrew.status === 401 || otherCrew.status === 400, `HTTP ${otherCrew.status}`);

// ── The receipt when an invoice is marked paid ────────────────────────────
await call("PATCH", `/api/orders/${orderId}/status`, { token: owner, body: { status: "completed" } });
const draft = (await call("GET", `/api/invoices/prefill?orderId=${orderId}`, { token: owner })).json?.draft;
const issued = await call("POST", "/api/invoices", { token: owner, body: { orderId, draft } });
const invoiceId = issued.json?.invoice?.id;
const before = Date.now();
await call("PATCH", `/api/invoices/${invoiceId}`, { token: owner, body: { paid: true } });
await new Promise((resolve) => setTimeout(resolve, 1500));
const outbox = new URL("../.mail-outbox/", import.meta.url).pathname;
const receipts = readdirSync(outbox)
  .filter((name) => statSync(outbox + name).mtimeMs >= before - 500)
  .map((name) => readFileSync(outbox + name, "utf8"))
  .filter((mail) => mail.includes(email) && /Zahlung|Quittung|receipt/i.test(mail.split("\n").find((line) => line.startsWith("Subject:")) ?? ""));
check("Marking the invoice paid sends the receipt for the rest", issued.status === 201 && receipts.length === 1, `invoice HTTP ${issued.status}, receipts ${receipts.length}`);

// The test's team member goes again.
if (hired.json?.employee?.id) await call("DELETE", `/api/crew/employees/${hired.json.employee.id}`, { token: owner });
