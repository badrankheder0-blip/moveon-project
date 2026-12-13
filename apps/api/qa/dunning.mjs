// Dunning in three stages: the payment reminder, the first and the final
// Mahnung, by hand or on the clock, with fees named in the letter and never
// added to the invoice.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { createRequire } from "node:module";

import { book, call, check, login, register, results } from "./lib.mjs";

const OUTBOX = new URL("../.mail-outbox/", import.meta.url).pathname;
const owner = await login(process.env.OWNER_EMAIL ?? "owner@moveongo.test", process.env.OWNER_PASSWORD ?? "OwnerPass123!");
// The database driver the db package uses, and the root .env's DATABASE_URL.
const requireFromDb = createRequire(new URL("../../../packages/db/package.json", import.meta.url));
const postgres = (await import(requireFromDb.resolve("postgres"))).default;
const rootEnv = readFileSync(new URL("../../../.env", import.meta.url), "utf8");
const databaseUrl = process.env.DATABASE_URL ?? rootEnv.match(/^DATABASE_URL=['"]?([^'"\r\n]+)/m)?.[1];
const sql = postgres(databaseUrl, { max: 1 });

function mailWith(address, text) {
  const files = readdirSync(OUTBOX)
    .filter((f) => f.endsWith(".html"))
    .map((f) => ({ f, t: statSync(join(OUTBOX, f)).mtimeMs }))
    .sort((a, b) => b.t - a.t)
    .slice(0, 40);
  return files.some(({ f }) => {
    const html = readFileSync(join(OUTBOX, f), "utf8");
    return html.includes(address) && html.includes(text);
  });
}

console.log("Dunning");

// A fee for the first Mahnung, the way Settings stores it.
const [previous] = await sql`select value from site_settings where key = 'company.dunning2Fee'`;
await sql`insert into site_settings (key, value, "group", label) values ('company.dunning2Fee', '5.00', 'company', 'Mahngebühr 1') on conflict (key) do update set value = '5.00'`;

const email = `dun-${Date.now()}@test.de`;
const token = await register(email);
const { order } = await book(token, email, { ahead: 57 });
await call("PATCH", `/api/orders/${order.json.id}/status`, { token: owner, body: { status: "completed" } });
const invoice = (await call("POST", "/api/invoices", { token: owner, body: { orderId: order.json.id } })).json?.invoice;
await call("POST", `/api/invoices/${invoice.id}/send`, { token: owner, body: {} });

const first = await call("POST", `/api/invoices/${invoice.id}/remind`, { token: owner });
check("The first letter is the payment reminder", first.status === 200 && first.json?.stage === 1 && first.json?.invoice?.remindersSent === 1, `HTTP ${first.status}`);

const second = await call("POST", `/api/invoices/${invoice.id}/remind`, { token: owner });
await new Promise((r) => setTimeout(r, 600));
check("The next is the first Mahnung, with its fee", second.json?.stage === 2 && mailWith(email, "1. Mahnung") && mailWith(email, "Mahngebühr"), `HTTP ${second.status}`);
check("The fee is recorded beside the invoice, not on it", second.json?.invoice?.totalGross === invoice.totalGross && (second.json?.invoice?.dunning ?? []).some((d) => d.stage === 2 && d.fee === "5.00"));

// The clock: the first Mahnung was fifteen days ago.
await sql`update invoices set last_reminder_at = now() - interval '15 days' where id = ${invoice.id}`;
const run = await call("POST", "/api/message-templates/run-scheduled", { token: owner });
await new Promise((r) => setTimeout(r, 600));
const [after] = await sql`select reminders_sent from invoices where id = ${invoice.id}`;
check("On the clock, the final Mahnung follows", run.json?.dunning >= 1 && after.reminders_sent === 3 && mailWith(email, "letzte Mahnung"), JSON.stringify(run.json));

const fourth = await call("POST", `/api/invoices/${invoice.id}/remind`, { token: owner });
check("Nothing comes after the final one", fourth.status === 422);

await call("PATCH", `/api/invoices/${invoice.id}`, { token: owner, body: { paid: true } });
await sql`update invoices set last_reminder_at = now() - interval '30 days', reminders_sent = 2 where id = ${invoice.id}`;
const paidRun = await call("POST", "/api/message-templates/run-scheduled", { token: owner });
const [paidAfter] = await sql`select reminders_sent from invoices where id = ${invoice.id}`;
check("A paid invoice is never dunned", paidAfter.reminders_sent === 2, JSON.stringify(paidRun.json));

if (previous) await sql`update site_settings set value = ${previous.value} where key = 'company.dunning2Fee'`;
else await sql`delete from site_settings where key = 'company.dunning2Fee'`;
await sql.end();

const failed = results.filter((r) => !r.ok).length;
console.log(`\n${results.length - failed}/${results.length} passed`);
process.exit(failed ? 1 : 0);
