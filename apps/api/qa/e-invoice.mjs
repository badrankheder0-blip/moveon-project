// The XRechnung (EN 16931, CII) for a business customer's invoice and for a
// cancellation invoice. Writes the XML to E_INVOICE_OUT when set, so it can
// be run through the official rules (see the commit that added this).
import { writeFileSync } from "node:fs";

import { API, book, call, check, login, register, results } from "./lib.mjs";

const owner = await login(process.env.OWNER_EMAIL ?? "owner@moveongo.test", process.env.OWNER_PASSWORD ?? "OwnerPass123!");
const out = process.env.E_INVOICE_OUT;

console.log("E-invoice (XRechnung)");

const email = `einv-${Date.now()}@test.de`;
const token = await register(email);
// The invoice is addressed to the customer's profile address (never to the job's addresses).
await call("PATCH", "/api/users/me", { token, body: { profileAddress: { street: "Königsallee", houseNumber: "1", zip: "40212", city: "Düsseldorf" } } });
const { order } = await book(token, email, { ahead: 61 });
await call("PATCH", `/api/orders/${order.json.id}/status`, { token: owner, body: { status: "completed" } });
const invoice = (await call("POST", "/api/invoices", { token: owner, body: { orderId: order.json.id } })).json?.invoice;
check("An issued invoice", Boolean(invoice?.number));

const xmlOf = async (path) => {
  const response = await fetch(`${API}${path}`, { headers: { authorization: `Bearer ${owner}` } });
  return { status: response.status, type: response.headers.get("content-type") ?? "", text: await response.text() };
};

const xml = await xmlOf(`/api/invoices/${invoice.id}/export?format=xml`);
check("Its XRechnung downloads", xml.status === 200 && xml.type.startsWith("application/xml") && xml.text.includes("xrechnung_3.0"), `HTTP ${xml.status} ${xml.text.slice(0, 160)}`);
const grand = xml.text.match(/<ram:GrandTotalAmount>([\d.-]+)</)?.[1];
check("…with the invoice's own total", Number(grand) === Number(invoice.totalGross), `${grand} vs ${invoice.totalGross}`);
if (out) writeFileSync(`${out}/invoice.xml`, xml.text);

await call("POST", `/api/invoices/${invoice.id}/send`, { token: owner, body: { attachPdf: true } });
await call("PATCH", `/api/invoices/${invoice.id}`, { token: owner, body: { status: "cancelled", reason: "Test" } });
const credit = await xmlOf(`/api/invoices/${invoice.id}/export?format=xml&variant=cancellation`);
check("The cancellation invoice is a credit note referring to it", credit.status === 200 && credit.text.includes("<ram:TypeCode>381</ram:TypeCode>") && credit.text.includes(invoice.number), `HTTP ${credit.status}`);
if (out) writeFileSync(`${out}/credit.xml`, credit.text);

const failed = results.filter((r) => !r.ok).length;
console.log(`\n${results.length - failed}/${results.length} passed`);
process.exit(failed ? 1 : 0);
