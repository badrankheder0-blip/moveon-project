/**
 * An invoice reports what is still owed after part payments, so the
 * "Offen" and "Überfällig" cards count the rest, not the whole total.
 */
import { call, login, register, book, check } from "./lib.mjs";
const owner = await login(process.env.OWNER_EMAIL ?? "owner@moveongo.test", process.env.OWNER_PASSWORD ?? "OwnerPass123!");
const email = `out-${Date.now()}@test.de`; const t = await register(email);
const { order } = await book(t, email, { ahead: 47 });
const id = order?.json?.id; const total = Number(order?.json?.totalGross);
await call("PATCH", `/api/orders/${id}/status`, { token: owner, body: { status: "completed" } });
await call("POST", "/api/invoices", { token: owner, body: { orderId: id } });
await call("POST", `/api/payments/${id}`, { token: owner, body: { amount: "100.00", kind: "deposit", method: "cash" } });
const inv = ((await call("GET", `/api/invoices?orderId=${id}`, { token: owner })).json?.invoices ?? [])[0];
check("A part-paid invoice owes the rest, not the total", Number(inv?.outstanding) === Math.round((total - 100) * 100) / 100, `total ${inv?.totalGross}, outstanding ${inv?.outstanding}`);
await call("POST", `/api/payments/${id}`, { token: owner, body: { amount: (total - 100).toFixed(2), kind: "balance", method: "cash" } });
const done = ((await call("GET", `/api/invoices?orderId=${id}`, { token: owner })).json?.invoices ?? [])[0];
check("Paid in full: nothing outstanding, and the invoice is paid", done?.outstanding === "0.00" && done?.status === "paid", `${done?.status} ${done?.outstanding}`);
