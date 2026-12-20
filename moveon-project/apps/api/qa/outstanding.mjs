/**
 * An invoice reports what is still owed after part payments, so the
 * "Offen" and "Überfällig" cards count the rest, not the whole total.
 */
import { call, login, register, book, check, complete, invoiceFor } from "./lib.mjs";
const owner = await login(process.env.OWNER_EMAIL ?? "owner@moveongo.test", process.env.OWNER_PASSWORD ?? "OwnerPass123!");
const email = `out-${Date.now()}@test.de`; const t = await register(email);
const { order } = await book(t, email, { ahead: 47 });
const id = order?.json?.id; const total = Number(order?.json?.totalGross);
await complete(id, owner);
// The draft made on completion goes out; payments then settle the sent invoice.
await call("POST", `/api/invoices/${(await invoiceFor(id, owner))?.id}/send`, { token: owner, body: {} });
await call("POST", `/api/payments/${id}`, { token: owner, body: { amount: "100.00", kind: "deposit", method: "cash" } });
const inv = ((await call("GET", `/api/invoices?orderId=${id}`, { token: owner })).json?.invoices ?? [])[0];
check("A part-paid invoice owes the rest, not the total", Number(inv?.outstanding) === Math.round((total - 100) * 100) / 100, `total ${inv?.totalGross}, outstanding ${inv?.outstanding}`);
await call("POST", `/api/payments/${id}`, { token: owner, body: { amount: (total - 100).toFixed(2), kind: "balance", method: "cash" } });
const done = ((await call("GET", `/api/invoices?orderId=${id}`, { token: owner })).json?.invoices ?? [])[0];
check("Paid in full: nothing outstanding, and the invoice is paid", done?.outstanding === "0.00" && done?.status === "paid", `${done?.status} ${done?.outstanding}`);
// A draft nobody sent yet stays a draft however much is paid: it still has to go out.
{
  const other = `out-draft-${Date.now()}@test.de`; const t2 = await register(other);
  const second = (await book(t2, other, { ahead: 48 })).order?.json;
  await complete(second?.id, owner);
  await call("POST", `/api/payments/${second?.id}`, { token: owner, body: { amount: second?.totalGross, kind: "balance", method: "cash" } });
  const draft = await invoiceFor(second?.id, owner);
  check("A paid-up order's unsent draft stays a draft, to be sent", draft?.status === "draft", draft?.status);
  await call("POST", `/api/invoices/${draft?.id}/send`, { token: owner, body: {} });
  const sent = ((await call("GET", `/api/invoices?orderId=${second?.id}`, { token: owner })).json?.invoices ?? [])[0];
  check("…and reads paid as soon as it is sent", sent?.status === "paid", sent?.status);
}
