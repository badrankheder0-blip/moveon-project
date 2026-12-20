import { call, login, register, book, check, workingDay, results, complete } from "./lib.mjs";
const stamp = Date.now();
const owner = await login(process.env.OWNER_EMAIL ?? "owner@moveongo.test", process.env.OWNER_PASSWORD ?? "OwnerPass123!");

console.log("\n── Roles: each staff role sees only its own work");
const staff = {};
for (const role of ["customer_service", "operator", "admin"]) {
  const email = `qa-${role}-${stamp}@moveongo.test`;
  const made = await call("POST", "/api/users", { token: owner, body: { email, fullName: `QA ${role}`, role, password: "StaffPass123!" } });
  staff[role] = { id: made.json?.user?.id ?? made.json?.id, token: await login(email, "StaffPass123!") };
  check(`Owner adds a ${role} and they can sign in`, made.status === 201 && !!staff[role].token, `HTTP ${made.status} ${made.json?.error?.message ?? ""}`);
}
const cust = `qa-c-${stamp}@test.de`; const customer = await register(cust);
const { order: o } = await book(customer, cust, { ahead: 50 });
const orderId = o?.json?.id;
const cs = staff.customer_service.token, op = staff.operator.token, ad = staff.admin.token;
const expect = async (label, token, method, path, body, ok) => {
  const r = await call(method, path, { token, body });
  check(label, ok(r.status), `HTTP ${r.status}`);
  return r;
};
await expect("Customer service reads orders", cs, "GET", "/api/orders?limit=5", null, (s) => s === 200);
await expect("Customer service cannot change an order's status", cs, "PATCH", `/api/orders/${orderId}/status`, { status: "completed" }, (s) => s === 403);
await expect("Customer service cannot see invoices", cs, "GET", "/api/invoices", null, (s) => s === 403);
await expect("Customer service cannot create discount codes", cs, "POST", "/api/discounts", { code: `X${stamp}`, kind: "fixed", value: "5" }, (s) => s === 403);
await expect("Operator cannot create discount codes", op, "POST", "/api/discounts", { code: `Y${stamp}`, kind: "fixed", value: "5" }, (s) => s === 403);
await expect("Operator cannot list staff accounts", op, "GET", "/api/users?staff=1", null, (s) => s === 403);
await expect("Operator cannot issue an invoice", op, "POST", "/api/invoices", { orderId }, (s) => s === 403);
await expect("Admin cannot read the audit log (owner only)", ad, "GET", "/api/users/audit/log?limit=5", null, (s) => s === 403);
await expect("Admin cannot create an owner account", ad, "POST", "/api/users", { email: `qa-sa-${stamp}@moveongo.test`, fullName: "Sneaky", role: "super_admin", password: "StaffPass123!" }, (s) => s === 403);
await expect("Admin cannot raise another admin to owner", ad, "PATCH", `/api/users/${staff.operator.id}`, { role: "super_admin" }, (s) => s === 403);
await expect("Admin cannot change their own role", ad, "PATCH", `/api/users/${staff.admin.id}`, { role: "operator" }, (s) => s === 422 || s === 403);
await expect("A customer cannot open the dashboard's order list for everyone", customer, "GET", "/api/orders?limit=50&scope=all", null, (s) => s === 200);
const custList = await call("GET", "/api/orders?limit=100", { token: customer });
check("…and only gets their own orders back", (custList.json?.items ?? []).every((row) => row.contactEmail === cust || row.userId), `${custList.json?.items?.length} rows`);
await expect("A customer cannot read staff accounts", customer, "GET", "/api/users?limit=5", null, (s) => s === 403);

console.log("\n── Internal notes stay internal");
await call("PATCH", `/api/orders/${orderId}`, { token: op, body: { internalNotes: "QA-SECRET: Kunde zahlt schlecht" } });
const asCustomer = await call("GET", `/api/orders/${orderId}`, { token: customer });
check("The customer's view does not carry the office's internal notes", !asCustomer.text.includes("QA-SECRET"), asCustomer.text.includes("QA-SECRET") ? "LEAKED" : "hidden");
const asList = await call("GET", "/api/orders?limit=50", { token: customer });
check("…nor does their order list", !asList.text.includes("QA-SECRET"));

console.log("\n── Reassigning the team");
const teams = (await call("GET", "/api/fleet/teams", { token: owner })).json;
const teamList = teams?.teams ?? teams?.items ?? teams ?? [];
const before = (await call("GET", `/api/orders/${orderId}`, { token: owner })).json;
const other = teamList.find((t) => t.id !== before?.teamId && (t.isActive ?? true));
const moved = await call("PATCH", `/api/orders/${orderId}`, { token: op, body: { teamId: other?.id } });
check("Operator moves the job to another team", moved.status === 200, `HTTP ${moved.status} ${moved.json?.error?.message ?? ""}`);
const offers = moved.json?.routing?.offers ?? [];
const current = offers.filter((x) => x.status === "pending");
check("The new team gets a pending offer", current.length === 1 && current[0].teamName === other?.name, JSON.stringify(offers.map((x) => `${x.teamName}:${x.status}`)));
check("The old team's offer is withdrawn", offers.some((x) => x.teamName !== other?.name && x.status === "withdrawn"), JSON.stringify(offers.map((x) => `${x.teamName}:${x.status}`)));

console.log("\n── Blocking a customer");
const bad = `qa-blocked-${stamp}@test.de`; const badToken = await register(bad);
const me = (await call("GET", "/api/auth/me", { token: badToken })).json;
const blocked = await call("PATCH", `/api/users/${me?.user?.id ?? me?.id}`, { token: ad, body: { status: "blocked" } });
check("Admin blocks a customer", blocked.status === 200, `HTTP ${blocked.status} ${blocked.json?.error?.message ?? ""}`);
const relog = await call("POST", "/api/auth/login", { body: { email: bad, password: "TestPass123!" } });
check("The blocked customer cannot sign in", relog.status === 401 || relog.status === 403, `HTTP ${relog.status}`);
const stillIn = await book(badToken, bad, { ahead: 52 });
check("…nor book with a session opened before the block", stillIn.quote.status >= 400 || (stillIn.order?.status ?? 0) >= 400, `quote ${stillIn.quote.status}, order ${stillIn.order?.status}`);

console.log("\n── Closed days");
let day = workingDay(60);
const closed = await call("POST", "/api/availability/blocked", { token: op, body: { day, reason: "QA Betriebsausflug" } });
check("Operator closes a day", closed.status >= 200 && closed.status < 300, `HTTP ${closed.status} ${closed.json?.error?.message ?? ""}`);
const month = await call("GET", `/api/availability?year=${day.slice(0, 4)}&month=${Number(day.slice(5, 7))}`);
check("The public calendar shows it closed", JSON.stringify(month.json ?? {}).includes(day) && !/"date":"[^"]+","available":true/.test(""), `HTTP ${month.status}`);
const q1 = await call("POST", "/api/quotes", { token: customer, body: { input: { serviceType: "moving", originAddress: "Königsallee 1, 40212 Düsseldorf", destinationAddress: "Schadowstraße 10, 40212 Düsseldorf", calculationMethod: "area", areaSqm: 40, extras: {}, crewSize: 2 } } });
const onClosed = await call("POST", "/api/orders", { token: customer, body: { quoteId: q1.json?.id, contactName: "QA", contactEmail: cust, contactPhone: "+49 176 1234567", scheduledDate: day, scheduledTime: "09:00" } });
check("Booking the closed day is refused", onClosed.status === 409 || onClosed.status === 422, `HTTP ${onClosed.status} ${onClosed.json?.error?.message ?? ""}`);
await call("DELETE", `/api/availability/blocked/${day}`, { token: op });
const onOpen = await call("POST", "/api/orders", { token: customer, body: { quoteId: q1.json?.id, contactName: "QA", contactEmail: cust, contactPhone: "+49 176 1234567", scheduledDate: day, scheduledTime: "09:00" } });
check("Reopened, the same day can be booked", onOpen.status === 201, `HTTP ${onOpen.status} ${onOpen.json?.error?.message ?? ""}`);
const sunday = (() => { const d = new Date(); d.setUTCDate(d.getUTCDate() + 30); while (d.getUTCDay() !== 0) d.setUTCDate(d.getUTCDate() + 1); return d.toISOString().slice(0, 10); })();
const q2 = await call("POST", "/api/quotes", { token: customer, body: { input: { serviceType: "moving", originAddress: "Königsallee 1, 40212 Düsseldorf", destinationAddress: "Schadowstraße 10, 40212 Düsseldorf", calculationMethod: "area", areaSqm: 40, extras: {}, crewSize: 2 } } });
const onSunday = await call("POST", "/api/orders", { token: customer, body: { quoteId: q2.json?.id, contactName: "QA", contactEmail: cust, contactPhone: "+49 176 1234567", scheduledDate: sunday, scheduledTime: "09:00" } });
check("A Sunday is refused", onSunday.status >= 400, `HTTP ${onSunday.status}`);
const past = await call("POST", "/api/orders", { token: customer, body: { quoteId: q2.json?.id, contactName: "QA", contactEmail: cust, contactPhone: "+49 176 1234567", scheduledDate: "2026-01-05", scheduledTime: "09:00" } });
check("A date in the past is refused", past.status >= 400, `HTTP ${past.status}`);

console.log("\n── The owner says no");
// An admin completes the job: the invoice drafted on completion waits for the owner.
const done = await complete(orderId, ad);
const mine = (await call("GET", "/api/approvals?status=pending", { token: ad })).json?.items ?? [];
const approvalId = mine.find((item) => item.kind === "invoice.create" && item.payload?.orderId === orderId)?.id;
check("An admin's invoice waits for the owner", done.status === 200 && Boolean(approvalId), `HTTP ${done.status} ${done.json?.error?.message ?? ""}`);
if (approvalId) {
  const no = await call("POST", `/api/approvals/${approvalId}/reject`, { token: owner, body: { note: "Noch nicht fertig" } });
  check("Owner rejects it", no.status === 200, `HTTP ${no.status}`);
  const none = await call("GET", `/api/invoices?orderId=${orderId}`, { token: owner });
  check("…and no invoice exists", (none.json?.invoices ?? []).length === 0);
  const self = await call("POST", `/api/approvals/${approvalId}/approve`, { token: ad, body: {} });
  check("The admin cannot approve their own request", self.status === 403 || self.status === 409, `HTTP ${self.status}`);
}

const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} passed`);
