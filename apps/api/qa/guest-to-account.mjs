// A request sent without an account reaches the account once its address is proven.
//
// Sign-up sends a confirmation link; until it is used the guest request stays
// out of the account (anyone can type any address), and once it is used the
// request appears there. A second account cannot claim it later.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

import { call, check, register, results, workingDay } from "./lib.mjs";

const OUTBOX = new URL("../.mail-outbox/", import.meta.url).pathname;
const stamp = Date.now();
const email = `guest-${stamp}@test.de`;

function latestMailTo(address) {
  const files = readdirSync(OUTBOX)
    .filter((f) => f.endsWith(".html"))
    .map((f) => ({ f, t: statSync(join(OUTBOX, f)).mtimeMs }))
    .sort((a, b) => b.t - a.t)
    .slice(0, 40);
  for (const { f } of files) {
    const html = readFileSync(join(OUTBOX, f), "utf8");
    if (html.includes(address)) return html;
  }
  return null;
}

console.log("Guest request → account");

let request;
let ahead = 34;
do {
  request = await call("POST", "/api/requests", {
    body: { customerType: "private", contactName: "Gast Kunde", contactFirstName: "Gast", contactLastName: "Kunde", contactEmail: email.toUpperCase(), contactPhone: "+49 170 5556667", locale: "de", jobs: [{ service: "renovation", address: "Schildergasse 5, 50667 Köln", date: workingDay(ahead), window: "10:00–12:00", summary: "Malerarbeiten · 18 m²" }] },
  });
  ahead += 2;
} while (request.status === 409 || (request.status === 422 && /holiday|Feiertag/i.test(request.json?.error?.message ?? "")));
check("A guest sends a request", request.status === 201, `HTTP ${request.status}`);

const token = await register(email);
const before = (await call("GET", "/api/requests/mine", { token })).json;
check("Right after sign-up it is not in the account yet", Array.isArray(before?.items ?? before?.requests ?? []) && JSON.stringify(before).indexOf(request.json?.reference ?? "§") === -1);
const me = (await call("GET", "/api/auth/me", { token })).json?.user;
check("The account shows as not confirmed", me?.emailVerified === false, JSON.stringify(me?.emailVerified));

await new Promise((r) => setTimeout(r, 1500));
const mail = latestMailTo(email);
const link = mail?.match(/email-bestaetigen\?token=([A-Za-z0-9%_\-.~]+)/);
check("Sign-up sends the confirmation link", Boolean(link));

const confirmed = await call("POST", "/api/auth/verify-email", { body: { token: decodeURIComponent(link?.[1] ?? "") } });
check("The link confirms the address", confirmed.status === 204, `HTTP ${confirmed.status}`);
const after = (await call("GET", "/api/requests/mine", { token })).json;
check("…and the guest request now appears in the account", JSON.stringify(after).includes(request.json?.reference ?? "§"));
check("The account shows as confirmed", (await call("GET", "/api/auth/me", { token })).json?.user?.emailVerified === true);

// The booking planner can prefill the company's contact immediately, without a second save.
const workEmail = `business-${stamp}@example.test`;
const workName = "QA Transport GmbH";
const account = await register(workEmail, { customerType: "business", companyName: `  ${workName}  `, phone: "+49 221 4710 011" });
const profile = (await call("GET", "/api/users/me", { token: account })).json;
check("Business signup saves the trimmed company separately from the contact", profile?.companyName === workName && profile?.fullName === "QA Kunde");
check("Company email and phone are available to booking", profile?.email === workEmail && profile?.phone === "+49 221 4710 011");
const personal = await register(`private-${stamp}@example.test`, { companyName: workName });
const individual = (await call("GET", "/api/users/me", { token: personal })).json;
check("A private account does not inherit a stale company field", individual?.customerType === "private" && individual.companyName == null);

const failed = results.filter((r) => !r.ok).length;
console.log(`\n${results.length - failed}/${results.length} passed`);
process.exit(failed ? 1 : 0);
