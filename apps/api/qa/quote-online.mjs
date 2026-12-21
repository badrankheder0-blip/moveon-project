/**
 * A website request with two jobs, and the customer answering online:
 * - one request → one quote per job, each with its own address and day,
 *   both under the customer's ANF number;
 * - only the customer the quote belongs to can accept or decline it;
 * - accepting makes a confirmed order on the day the customer asked for
 *   (for work on a set day), and a second accept is refused;
 * - assigning who visits books the visit (request → visit).
 */
import { call, login, register, check, workingDay } from "./lib.mjs";

const owner = await login(process.env.OWNER_EMAIL ?? "owner@moveongo.test", process.env.OWNER_PASSWORD ?? "OwnerPass123!");
const stamp = Date.now();
const email = `online-${stamp}@test.de`;
const token = await register(email);
const other = await register(`online-other-${stamp}@test.de`);

let res;
let ahead = 20;
do {
  const visit = workingDay(ahead);
  let pickup = workingDay(ahead + 1);
  if (pickup === visit) pickup = workingDay(ahead + 2);
  res = await call("POST", "/api/requests", {
    token,
    body: {
      customerType: "private",
      contactName: "On Line",
      contactFirstName: "On",
      contactLastName: "Line",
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
check("The request is filed", res.status === 201 && /^ANF-/.test(reference ?? ""), `HTTP ${res.status} ${res.json?.error?.message ?? reference}`);

const list = (await call("GET", `/api/sales-quotes?q=${reference}`, { token: owner })).json?.quotes ?? [];
const renovation = list.find((q) => q.service === "renovation");
const disposal = list.find((q) => q.service === "disposal");
check("One quote per job, under the same ANF number", list.length === 2 && list.every((q) => q.requestReference === reference), list.map((q) => `${q.number} ${q.service}`).join(", "));
check("Each quote keeps its own address and day", renovation?.address?.includes("Düsseldorf") && disposal?.address?.includes("Hagen") && renovation?.visitDate !== disposal?.visitDate, `${renovation?.address} ${renovation?.visitDate} / ${disposal?.address} ${disposal?.visitDate}`);

const booked = await call("PATCH", `/api/sales-quotes/${renovation?.id}`, { token: owner, body: { visitBy: "Team A" } });
check("Naming who visits books the visit", booked.json?.quote?.status === "visit", `${booked.status} ${booked.json?.quote?.status}`);

await call("PATCH", `/api/sales-quotes/${disposal?.id}`, { token: owner, body: { lines: [{ description: "Abholung", qty: 1, unitNet: 150, service: "disposal" }] } });
const sent = await call("POST", `/api/sales-quotes/${disposal?.id}/send`, { token: owner, body: {} });
check("The office sends the disposal quote", sent.status === 200 && sent.json?.quote?.status === "sent", `HTTP ${sent.status} ${sent.json?.error?.message ?? ""}`);

// Accepting names the day of the work: the one the customer asked for.
const when = { date: disposal?.visitDate, time: "10:00" };
const stranger = await call("POST", `/api/requests/mine/${disposal?.id}/accept`, { token: other, body: when });
check("Another customer cannot accept it", stranger.status === 404, `HTTP ${stranger.status}`);
const anonymous = await call("POST", `/api/requests/mine/${disposal?.id}/accept`, { body: when });
check("Nobody signed out can accept it", anonymous.status === 401, `HTTP ${anonymous.status}`);

const undated = await call("POST", `/api/requests/mine/${disposal?.id}/accept`, { token, body: {} });
check("Accepting without a day is refused", undated.status === 422, `HTTP ${undated.status}`);
const accepted = await call("POST", `/api/requests/mine/${disposal?.id}/accept`, { token, body: when });
const orderId = accepted.json?.order?.id;
const order = orderId ? (await call("GET", `/api/orders/${orderId}`, { token: owner })).json : null;
check("The customer accepts: a confirmed order", accepted.status === 200 && order?.status === "confirmed", `HTTP ${accepted.status} ${accepted.json?.error?.message ?? order?.reference}`);
check("…on the day the customer asked for, at the Hagen address", order?.scheduledDate === disposal?.visitDate && order?.originAddress?.includes("Hagen") && order?.serviceType === "disposal", `${order?.scheduledDate} ${order?.originAddress}`);
check("…with a deposit like a booking from the planner", Number(order?.depositAmount) > 0, `deposit ${order?.depositAmount}`);
const again = await call("POST", `/api/requests/mine/${disposal?.id}/accept`, { token, body: when });
check("Accepting twice is refused", again.status === 409, `HTTP ${again.status}`);

const mine = (await call("GET", "/api/requests/mine", { token })).json?.items ?? [];
check("The account lists both jobs with their service", mine.filter((r) => r.reference === reference).map((r) => r.service).sort().join(",") === "disposal,renovation", mine.map((r) => `${r.reference} ${r.service}`).join(", "));

// A single company visit covers more than one service. Accepting keeps the
// site details while the date of the visit stays separate from the work.
const officeEmail = `office-${stamp}@example.test`;
const company = await register(officeEmail, { customerType: "business" });
const access = { floor: 5, lift: true, fit: "all", parking: "lotMedium", notes: "Tor 3" };
const visitRequest = await call("POST", "/api/requests", {
  token: company,
  body: {
    customerType: "business", company: "QA GmbH", contactName: "Eva Marie Test", contactFirstName: "Eva Marie",
    contactLastName: "Test", contactEmail: officeEmail, contactPhone: "+49 176 0000000",
    jobs: [{ service: "visit", services: ["cleaning", "disposal"], address: "Schadowstraße 10, 40212 Düsseldorf", access,
      summary: "Leistungen: Reinigung, Entrümpelung", date: workingDay(34), window: "10:00–12:00" }],
  },
});
const visitId = visitRequest.json?.quotes?.[0]?.id;
check("Company requests one visit", visitRequest.status === 201 && !!visitId);
if (visitId) {
  await call("PATCH", `/api/sales-quotes/${visitId}`, { token: owner, body: { lines: [
    { description: "Reinigung", qty: 3, unitNet: 137.14, service: "cleaning" },
    { description: "Abholung", qty: 2, unitNet: 75.30 },
  ] } });
  await call("POST", `/api/sales-quotes/${visitId}/send`, { token: owner, body: {} });
  const answer = await call("POST", `/api/requests/mine/${visitId}/accept`, { token: company, body: { date: workingDay(46), time: "14:00" } });
  const job = (await call("GET", `/api/orders/${answer.json?.order?.id}`, { token: owner })).json;
  check("The order retains the company and split contact name", job?.company === "QA GmbH" && job?.contactFirstName === "Eva Marie" && job?.contactLastName === "Test");
  check("The job keeps the scheduled work day and both services", job?.scheduledDate === workingDay(46) && job?.answers?.services?.value === "cleaning,disposal");
  check("Floor and lift match the visit", job?.originFloor === 5 && job?.originHasElevator === true);
  check("Access details reach the office", ["fit", "parking", "notes"].every((key) => job?.answers?.[`prop.service.${key}`]?.value === access[key]));
  // A single tagged price line must not hide the other service in the visit.
  const invoice = (await call("GET", `/api/invoices/prefill?orderId=${job?.id}`, { token: owner })).json?.draft;
  check("The invoice still lists both services even without a tag on each line", invoice?.details?.services?.length === 2);

}

// A phone quote edited in the planner has a second address and item counts.
const desk = (await call("GET", "/api/catalog?kind=furniture")).json?.items?.find((item) => item.name === "Schreibtisch");
const officeMove = await call("POST", "/api/sales-quotes", {
  token: owner,
  body: {
    customerName: "Test Move", customerEmail: `move-${stamp}@example.test`, service: "moving", address: "Königsallee 1, 40212 Düsseldorf",
    booking: {
      services: { moving: true }, addresses: { to: { text: "Schadowstraße 10, 40212 Düsseldorf" } },
      access: { from: { floor: 1, lift: false }, to: { floor: 8, lift: true } },
      moving: { method: "items", rooms: [{ items: [{ catalogId: desk?.id, count: 3, prep: "both" }] }], crewSize: 3, packing: true, secondVan: true },
      answers: { "extra.home.test": "Tor B" },
    },
    lines: [{ description: "Office move", qty: 2, unitNet: 110, service: "moving" }], vatRate: 19,
  },
});
const move = `/api/sales-quotes/${officeMove.json?.quote?.id}`;
await call("POST", `${move}/send`, { token: owner, body: {} });
const bookedMove = await call("POST", `${move}/accept`, { token: owner, body: { scheduledDate: workingDay(50), scheduledTime: "14:00" } });
const job = (await call("GET", `/api/orders/${bookedMove.json?.order?.id}`, { token: owner })).json;
check("The accepted order keeps both stops and access", job?.originFloor === 1 && job?.destinationFloor === 8 && job?.destinationHasElevator && job?.destinationAddress?.startsWith("Schadowstraße 10"));
check("The inventory and assembly quantities survive acceptance", desk && job?.selectedItems?.[desk.id] === 3 && job?.extraServices?.assemblyItems?.[desk.id] === 3 && job?.extraServices?.disassemblyItems?.[desk.id] === 3);
check("The agreed price survives crew and option details", job?.crewSize === 3 && job?.extraServices?.packingService && job?.extraServices?.secondVan && job?.answers?.["extra.home.test"]?.value === "Tor B" && job?.totalGross === "261.80");

// After the offer is accepted the office can correct both addresses on the order.
const corrected = { "addr.from.text": "Schadowstraße 12, 40212 Düsseldorf", "addr.to.text": "Schadowstraße 14, 40212 Düsseldorf" };
const updated = await call("PATCH", `/api/orders/${job?.id}`, { token: owner, body: { answers: corrected } });
const prefill = async () => (await call("GET", `/api/invoices/prefill?orderId=${job?.id}`, { token: owner })).json?.draft;
const afterEdit = await prefill();
check("The invoice uses the corrected order addresses", updated.status === 200 && afterEdit?.details?.fromAddress === corrected["addr.from.text"] && afterEdit?.details?.toAddress === corrected["addr.to.text"]);
await call("PATCH", `/api/orders/${job?.id}`, { token: owner, body: { answers: { "addr.to.text": null } } });
check("Clearing the destination does not restore the address from the quote", (await prefill())?.details?.toAddress === "");
