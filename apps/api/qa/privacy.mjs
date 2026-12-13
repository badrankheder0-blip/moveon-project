// GDPR from the dashboard: the owner downloads everything held about a
// customer, and erases it — while invoices stay as the law requires.
import { API, book, call, check, login, register, results } from "./lib.mjs";

const owner = await login(process.env.OWNER_EMAIL ?? "owner@moveongo.test", process.env.OWNER_PASSWORD ?? "OwnerPass123!");
const admin = await login("admin@moveongo.de", "ChangeMe123!");

console.log("Customer data (GDPR)");

const email = `privacy-${Date.now()}@test.de`;
const token = await register(email);
const { order } = await book(token, email, { ahead: 59 });
check("A customer with a booking", order?.status === 201, `HTTP ${order?.status}`);

const exported = await fetch(`${API}/api/admin/customers/privacy/export?email=${encodeURIComponent(email)}`, { headers: { authorization: `Bearer ${owner}` } });
const document = exported.status === 200 ? await exported.json() : null;
check("The owner downloads everything held about them", Boolean(document?.accounts?.length === 1 && document.orders?.length === 1 && !("passwordHash" in (document.accounts[0] ?? {}))), `HTTP ${exported.status}`);

const byAdmin = await fetch(`${API}/api/admin/customers/privacy/export?email=${encodeURIComponent(email)}`, { headers: { authorization: `Bearer ${admin}` } });
check("Nobody but the owner can", byAdmin.status === 403, `HTTP ${byAdmin.status}`);

const blocked = await call("POST", "/api/admin/customers/privacy/erase", { token: owner, body: { email, confirm: email } });
check("Erasure waits while a booking is open", blocked.status === 409 && /UP-/.test(blocked.json?.error?.message ?? ""), blocked.json?.error?.message);

await call("PATCH", `/api/orders/${order.json.id}/status`, { token: owner, body: { status: "completed" } });
const invoice = (await call("POST", "/api/invoices", { token: owner, body: { orderId: order.json.id } })).json?.invoice;
await call("PATCH", `/api/invoices/${invoice.id}`, { token: owner, body: { paid: true } });

const mistyped = await call("POST", "/api/admin/customers/privacy/erase", { token: owner, body: { email, confirm: "someone@else.de" } });
check("The address has to be typed again to confirm", mistyped.status === 422);

const erased = await call("POST", "/api/admin/customers/privacy/erase", { token: owner, body: { email, confirm: email } });
check("Once done and paid, the owner erases it", erased.status === 200 && erased.json?.erased?.orders === 1 && erased.json?.erased?.invoicesKept === 1, JSON.stringify(erased.json));

const signIn = await call("POST", "/api/auth/login", { body: { email, password: "TestPass123!" } });
check("The account no longer signs in", signIn.status === 401 || signIn.status === 403, `HTTP ${signIn.status}`);

const after = (await call("GET", `/api/orders/${order.json.id}`, { token: owner })).json;
const shown = JSON.stringify(after);
check("The booking no longer names or reaches them", !shown.includes(email) && !shown.includes("+49 176 1234567") && !shown.includes("Königsallee"));

const kept = (await call("GET", `/api/invoices/${invoice.id}`, { token: owner })).json?.invoice;
check("The invoice stays as issued (retention duty)", kept?.number === invoice.number && kept?.totalGross === invoice.totalGross && kept?.customer?.email === email);

const failed = results.filter((r) => !r.ok).length;
console.log(`\n${results.length - failed}/${results.length} passed`);
process.exit(failed ? 1 : 0);
