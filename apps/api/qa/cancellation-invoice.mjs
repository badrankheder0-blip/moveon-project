// A sent invoice is never changed: cancelling it issues a cancellation
// invoice (Stornorechnung) with its own number that reverses it (GoBD).
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

import { API, book, call, check, login, register, results } from "./lib.mjs";

const OUTBOX = new URL("../.mail-outbox/", import.meta.url).pathname;
const owner = await login(process.env.OWNER_EMAIL ?? "owner@moveongo.test", process.env.OWNER_PASSWORD ?? "OwnerPass123!");

function latestMailTo(address, containing) {
  const files = readdirSync(OUTBOX)
    .filter((f) => f.endsWith(".html"))
    .map((f) => ({ f, t: statSync(join(OUTBOX, f)).mtimeMs }))
    .sort((a, b) => b.t - a.t)
    .slice(0, 40);
  for (const { f } of files) {
    const html = readFileSync(join(OUTBOX, f), "utf8");
    if (html.includes(address) && html.includes(containing)) return html;
  }
  return null;
}

async function invoicedOrder(ahead) {
  const email = `storno-${Date.now()}-${ahead}@test.de`;
  const token = await register(email);
  const { order } = await book(token, email, { ahead });
  const id = order?.json?.id;
  await call("PATCH", `/api/orders/${id}/status`, { token: owner, body: { status: "completed" } });
  const created = await call("POST", "/api/invoices", { token: owner, body: { orderId: id } });
  return { email, orderId: id, invoice: created.json?.invoice };
}

console.log("Cancellation invoices");

const sent = await invoicedOrder(53);
check("An invoice is issued", Boolean(sent.invoice?.number), sent.invoice?.status);
await call("POST", `/api/invoices/${sent.invoice.id}/send`, { token: owner, body: {} });

const cancelled = await call("PATCH", `/api/invoices/${sent.invoice.id}`, { token: owner, body: { status: "cancelled", reason: "Doppelt berechnet" } });
const storno = cancelled.json?.invoice?.details?.cancellation;
check("Cancelling a sent invoice issues a cancellation invoice", cancelled.status === 200 && /^ST-\d{4}-\d{4}$/.test(storno?.number ?? ""), JSON.stringify(storno ?? cancelled.json));
check("The invoice itself keeps its lines and total", cancelled.json?.invoice?.totalGross === sent.invoice.totalGross && JSON.stringify(cancelled.json?.invoice?.lines) === JSON.stringify(sent.invoice.lines));

await new Promise((r) => setTimeout(r, 1000));
check("The customer is emailed the cancellation invoice", Boolean(latestMailTo(sent.email, storno?.number ?? "§")));

const pdf = await fetch(`${API}/api/invoices/${sent.invoice.id}/export?format=pdf&variant=cancellation`, { headers: { authorization: `Bearer ${owner}` } });
const disposition = pdf.headers.get("content-disposition") ?? "";
check("Its PDF can be downloaded", pdf.status === 200 && pdf.headers.get("content-type") === "application/pdf" && disposition.includes("Stornorechnung"), `HTTP ${pdf.status} ${disposition}`);

const month = storno?.issueDate?.slice(0, 7);
const datev = await fetch(`${API}/api/invoices/export/datev?month=${month}`, { headers: { authorization: `Bearer ${owner}` } });
const csv = Buffer.from(await datev.arrayBuffer()).toString("latin1");
check("The accountant's export books both, the cancellation as a credit", csv.includes(sent.invoice.number) && csv.includes(storno?.number ?? "§") && /;"H";/.test(csv), `HTTP ${datev.status}`);

const again = await call("PATCH", `/api/invoices/${sent.invoice.id}`, { token: owner, body: { status: "cancelled" } });
check("Cancelling again issues nothing new", again.json?.invoice?.details?.cancellation?.number === storno?.number);

const draft = await invoicedOrder(55);
const dropped = await call("PATCH", `/api/invoices/${draft.invoice.id}`, { token: owner, body: { status: "cancelled" } });
check("A draft that was never sent is cancelled without one", dropped.status === 200 && dropped.json?.invoice?.status === "cancelled" && !dropped.json?.invoice?.details?.cancellation);

const failed = results.filter((r) => !r.ok).length;
console.log(`\n${results.length - failed}/${results.length} passed`);
process.exit(failed ? 1 : 0);
