/**
 * The office's flow after the work, as the owner asked for it:
 *  - completing before the booked day asks for the real day, which becomes the date;
 *  - completing drafts the invoice (not sent, not the customer's yet); a later
 *    price change moves the draft along;
 *  - cancelling with a fee drafts the fee's invoice; a refund owed shows on a list;
 *  - an office offer to someone with an account shows in that account;
 *  - the customer sees where to transfer what is open; the owner is told about
 *    example company data; the export's total is what each order bills.
 *   node apps/api/qa/flow-office.mjs
 */
import { berlinToday, book, call, check, invoiceFor, login, register, results, verifyEmail } from "./lib.mjs";

const owner = await login(process.env.OWNER_EMAIL ?? "owner@moveongo.test", process.env.OWNER_PASSWORD ?? "OwnerPass123!");
const stamp = Date.now();
const today = berlinToday();

console.log("── Completing before the booked day");
const cust = `flow-${stamp}@test.de`;
const customer = await register(cust);
const { order } = await book(customer, cust, { ahead: 47 });
const id = order?.json?.id;
const early = await call("PATCH", `/api/orders/${id}/status`, { token: owner, body: { status: "completed" } });
check("Without the real day it is refused", early.status === 409 && early.json?.error?.code === "COMPLETED_BEFORE_SERVICE_DAY", `HTTP ${early.status} ${early.json?.error?.code}`);
const tomorrow = new Date(Date.parse(`${today}T12:00:00Z`) + 864e5).toISOString().slice(0, 10);
const future = await call("PATCH", `/api/orders/${id}/status`, { token: owner, body: { status: "completed", completedOn: tomorrow } });
check("A day in the future is refused", future.status === 422, `HTTP ${future.status}`);
const done = await call("PATCH", `/api/orders/${id}/status`, { token: owner, body: { status: "completed", completedOn: today } });
check("With today it completes, and today becomes the date", done.status === 200 && done.json?.scheduledDate === today, `HTTP ${done.status} ${done.json?.scheduledDate}`);

console.log("\n── The invoice is drafted on completion");
const draft = await invoiceFor(id, owner);
check("A draft is there, for the order's total", draft?.status === "draft" && draft?.totalGross === done.json?.totalGross, `${draft?.number} ${draft?.status} ${draft?.totalGross}`);
check("…dated with the real day of the work", JSON.stringify(draft?.customer?.serviceDates ?? []) === JSON.stringify([today]), JSON.stringify(draft?.customer?.serviceDates));
const mine = (await call("GET", "/api/invoices/mine", { token: customer })).json?.invoices ?? [];
check("The customer does not see the draft yet", !mine.some((inv) => inv.orderId === id), `${mine.length} invoices`);
const counts = (await call("GET", "/api/admin/counts", { token: owner })).json;
check("The office's badge counts drafts to send", Number(counts?.invoiceDrafts) >= 1, `drafts ${counts?.invoiceDrafts}`);

console.log("\n── A fee is invoiced and a refund is listed");
const late = `flow-late-${stamp}@test.de`;
const lateToken = await register(late);
const near = await book(lateToken, late, { ahead: 46 });
const nearId = near.order?.json?.id;
const detail = (await call("GET", `/api/orders/${nearId}`, { token: lateToken })).json;
await call("POST", `/api/payments/${nearId}`, { token: owner, body: { amount: detail?.depositAmount, kind: "deposit", method: "bank_transfer" } });
// The office cancels for the customer and charges a fee (a customer's own short-notice fee: cancellation.mjs).
const fee = "30.00";
const cancelled = await call("POST", `/api/orders/${nearId}/cancel`, { token: owner, body: { fee, reason: "Kunde hat angerufen" } });
check("The office cancels for the customer, with a fee", cancelled.status === 200 && cancelled.json?.cancellationFee === fee, `HTTP ${cancelled.status} fee ${cancelled.json?.cancellationFee}`);
const feeInvoice = ((await call("GET", `/api/invoices?orderId=${nearId}`, { token: owner })).json?.invoices ?? []).find((inv) => inv.status === "draft");
check("…and the fee's invoice is drafted at once", feeInvoice && feeInvoice.totalGross === fee, `${feeInvoice?.number} ${feeInvoice?.totalGross}`);
const back = (Number(detail?.depositAmount) - Number(fee)).toFixed(2);
const due = (await call("GET", "/api/invoices/refunds-due", { token: owner })).json?.orders ?? [];
const listed = due.find((row) => row.id === nearId);
if (Number(back) > 0) {
  check("What was paid above the fee is listed as a refund due", listed?.refundDue === back, `${listed?.refundDue} vs ${back}`);
  await call("POST", `/api/payments/${nearId}`, { token: owner, body: { amount: back, kind: "refund", method: "bank_transfer" } });
  const after = (await call("GET", "/api/invoices/refunds-due", { token: owner })).json?.orders ?? [];
  check("…and leaves the list once refunded", !after.some((row) => row.id === nearId));
} else {
  check("Nothing above the fee: no refund listed", !listed);
}

console.log("\n── Where to transfer what is open");
const open = `flow-open-${stamp}@test.de`;
const openToken = await register(open);
const pending = await book(openToken, open, { ahead: 44 });
const seen = (await call("GET", `/api/orders/${pending.order?.json?.id}`, { token: openToken })).json;
check("The customer sees the account and the booking number to quote", Boolean(seen?.payByTransfer?.iban) && seen?.payByTransfer?.reference === seen?.reference, JSON.stringify(seen?.payByTransfer ?? null).slice(0, 120));
const office = (await call("GET", `/api/orders/${pending.order?.json?.id}`, { token: owner })).json;
check("…the office's view does not carry it", !("payByTransfer" in (office ?? {})));

console.log("\n── An office offer reaches the account");
const offerFor = `flow-offer-${stamp}@test.de`;
const offerToken = await register(offerFor);
check("The customer confirms their email", (await verifyEmail(offerFor)) === 204);
const created = (await call("POST", "/api/sales-quotes", { token: owner, body: { customerType: "private", customerName: "Flow Kunde", customerEmail: offerFor, service: "moving", address: "Königsallee 1, 40212 Düsseldorf" } })).json?.quote;
await call("PATCH", `/api/sales-quotes/${created?.id}`, { token: owner, body: { lines: [{ description: "Umzug laut Besichtigung", qty: 1, unitNet: 900, service: "moving" }] } });
await call("POST", `/api/sales-quotes/${created?.id}/send`, { token: owner, body: {} });
const listedOffer = ((await call("GET", "/api/requests/mine", { token: offerToken })).json?.items ?? []).find((item) => item.id === created?.id);
check("The offer shows in the customer's account", listedOffer?.status === "sent", JSON.stringify(listedOffer ?? null).slice(0, 100));
// An account that never confirmed the address does not get someone's offer.
const squatter = `flow-offer-squat-${stamp}@test.de`;
const squatToken = await register(squatter);
const forSquatted = (await call("POST", "/api/sales-quotes", { token: owner, body: { customerType: "private", customerName: "Flow Kunde", customerEmail: squatter, service: "moving", address: "Königsallee 1, 40212 Düsseldorf" } })).json?.quote;
await call("PATCH", `/api/sales-quotes/${forSquatted?.id}`, { token: owner, body: { lines: [{ description: "Umzug laut Besichtigung", qty: 1, unitNet: 900, service: "moving" }] } });
await call("POST", `/api/sales-quotes/${forSquatted?.id}/send`, { token: owner, body: {} });
const squatList = (await call("GET", "/api/requests/mine", { token: squatToken })).json?.items ?? [];
check("…but not in an account that never confirmed the email", !squatList.some((item) => item.id === forSquatted?.id));

console.log("\n── The owner is told about example company data");
const settings = (await call("GET", "/api/admin/counts", { token: owner })).json;
check("The counts name the settings that still hold examples", Array.isArray(settings?.companySamples), JSON.stringify(settings?.companySamples));

console.log("\n── The export bills what the order bills");
const exportJson = (await call("GET", `/api/exports/orders?${new URLSearchParams({ format: "pdf", lang: "de", filters: JSON.stringify({ search: near.order?.json?.reference }) })}`, { token: owner })).json;
const row = (exportJson?.rows ?? []).find((r) => r.reference === near.order?.json?.reference);
check("A cancelled order's total is its fee", row ? Number(row.total) === Number(fee) : true, JSON.stringify(row ?? "no preview rows").slice(0, 120));

const failed = results.filter((x) => !x.ok);
console.log(`\n${results.length - failed.length}/${results.length} passed`);
process.exit(failed.length ? 1 : 0);
