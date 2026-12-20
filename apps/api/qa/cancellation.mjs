/**
 * The cancellation terms come from Settings (free hours, fee), the customer
 * sees and pays them, staff may set a fee within the total, and a cancelled
 * order with a fee can be invoiced. Restores 48 h / €50 at the end.
 */
import { call, login, register, book, check, workingDay, invoiceFor } from "./lib.mjs";
const stamp = Date.now();
const owner = await login(process.env.OWNER_EMAIL ?? "owner@moveongo.test", process.env.OWNER_PASSWORD ?? "OwnerPass123!");
await call("GET", "/api/site/settings", { token: owner });
const setTerms = async (hours, fee) => {
  await call("POST", "/api/admin/config/drafts/settings", { token: owner, body: { ref: "company.cancellationFreeHours", value: hours } });
  await call("POST", "/api/admin/config/drafts/settings", { token: owner, body: { ref: "company.cancellationFee", value: fee } });
  return call("POST", "/api/admin/config/publish", { token: owner, body: {} });
};
const pub = await setTerms("100", "80.00");
check("Office sets 100 hours / €80 in Settings and publishes", pub.status === 200, `HTTP ${pub.status} ${pub.json?.error?.message ?? ""}`);
const theme = (await call("GET", "/api/site/theme")).json;
check("The website reads the new terms", theme?.booking?.cancellation?.freeHours === 100 && theme?.booking?.cancellation?.fee === "80.00", JSON.stringify(theme?.booking?.cancellation));

const cust = `cx-${stamp}@test.de`; const customer = await register(cust);
const soon = await book(customer, cust, { ahead: 3 });
const id = soon.order?.json?.id;
check("A booking three days out", soon.order?.status === 201, `HTTP ${soon.order?.status} ${soon.order?.json?.error?.message ?? ""}`);
const preview = (await call("GET", `/api/orders/${id}/cancel`, { token: customer })).json;
check("Cancelling now costs the new fee, and says the terms", preview?.fee === "80.00" && preview?.freeHours === 100, JSON.stringify(preview));
const old = await call("POST", `/api/orders/${id}/cancel`, { token: customer, body: { acceptedFee: "50.00" } });
check("Accepting the old €50 is refused (the fee changed)", old.status === 409, `HTTP ${old.status}`);
const cancelled = await call("POST", `/api/orders/${id}/cancel`, { token: customer, body: { acceptedFee: "80.00", reason: "Umzug verschoben" } });
check("Customer cancels, accepting €80", cancelled.status === 200 && cancelled.json?.cancellationFee === "80.00", `HTTP ${cancelled.status} fee ${cancelled.json?.cancellationFee}`);
const later = await book(customer, cust, { ahead: 40 });
const freePreview = (await call("GET", `/api/orders/${later.order?.json?.id}/cancel`, { token: customer })).json;
check("Far enough ahead it is free", freePreview?.fee === "0.00", JSON.stringify(freePreview));

console.log("\n── The fee is invoiced");
// Cancelling with a fee drafts its invoice at once: nothing is left on the to-invoice list.
const ready = await call("GET", "/api/invoices/ready", { token: owner });
const drafted = ((await call("GET", `/api/invoices?orderId=${id}`, { token: owner })).json?.invoices ?? []).find((one) => one.status === "draft");
check("The fee's invoice is drafted on cancelling, for €80", drafted && Number(drafted.totalGross) === 80 && !ready.json?.orders?.some((o) => o.id === id), `${drafted?.number} ${drafted?.totalGross}`);
const prefill = (await call("GET", `/api/invoices/prefill?orderId=${id}`, { token: owner })).json?.draft;
check("The draft holds one line: the cancellation fee", prefill?.lines?.length === 1 && /Storno/.test(prefill.lines[0].label), JSON.stringify(prefill?.lines));
await invoiceFor(id, owner);
const inv = ((await call("GET", `/api/invoices?orderId=${id}`, { token: owner })).json?.invoices ?? [])[0];
check("Invoice issued for €80, not the move", inv && Number(inv.totalGross) === 80, `${inv?.number} ${inv?.totalGross}`);
const vatOk = inv && Math.abs(Number(inv.netAmount) + Number(inv.vatAmount) - 80) < 0.005;
check("Net + VAT = €80", vatOk, `${inv?.netAmount} + ${inv?.vatAmount}`);
const free = await book(customer, cust, { ahead: 41 });
await call("POST", `/api/orders/${free.order?.json?.id}/cancel`, { token: customer, body: { acceptedFee: "0.00" } });
const noFee = await call("POST", "/api/invoices", { token: owner, body: { orderId: free.order?.json?.id } });
check("A free cancellation cannot be invoiced", noFee.status === 422, `HTTP ${noFee.status}`);

console.log("\n── The office cancels for the customer");
const a = await book(customer, cust, { ahead: 3 });
const policy = await call("POST", `/api/orders/${a.order?.json?.id}/cancel`, { token: owner, body: { fee: "policy", reason: "Kunde hat angerufen" } });
check("Office cancels with the fee the terms give", policy.status === 200 && policy.json?.cancellationFee === "80.00", `fee ${policy.json?.cancellationFee}`);
const b = await book(customer, cust, { ahead: 42 });
const own = await call("POST", `/api/orders/${b.order?.json?.id}/cancel`, { token: owner, body: { fee: "25" } });
check("…or with an amount of its own", own.json?.cancellationFee === "25.00", `fee ${own.json?.cancellationFee}`);
const c = await book(customer, cust, { ahead: 43 });
const none = await call("POST", `/api/orders/${c.order?.json?.id}/cancel`, { token: owner, body: {} });
check("…or none", none.json?.cancellationFee === "0.00", `fee ${none.json?.cancellationFee}`);
const d = await book(customer, cust, { ahead: 44 });
const tooMuch = await call("POST", `/api/orders/${d.order?.json?.id}/cancel`, { token: owner, body: { fee: "99999" } });
check("A fee above the order total is refused", tooMuch.status === 422, `HTTP ${tooMuch.status}`);
const sneaky = await book(customer, cust, { ahead: 45 });
const self = await call("POST", `/api/orders/${sneaky.order?.json?.id}/cancel`, { token: customer, body: { acceptedFee: "0.00", fee: "0" } });
check("A customer cannot set their own fee", self.status === 200 && self.json?.cancellationFee === "0.00", `fee ${self.json?.cancellationFee}`);

await setTerms("48", "50.00");
check("Terms restored to 48 h / €50", (await call("GET", "/api/site/theme")).json?.booking?.cancellation?.fee === "50.00");
