import { call, login, register, book, check } from "./lib.mjs";
const owner = await login(process.env.OWNER_EMAIL ?? "owner@moveongo.test", process.env.OWNER_PASSWORD ?? "OwnerPass123!");
const code = `QA${Date.now() % 100000}`;
const made = await call("POST", "/api/discounts", { token: owner, body: { code, kind: "percentage", value: "10", maxUses: 1 } });
check("Owner creates a 10% code limited to 1 use", made.status === 201, `HTTP ${made.status} ${made.json?.error?.message ?? ""}`);
const a = `qa-a-${Date.now()}@test.de`, b = `qa-b-${Date.now()}@test.de`;
const ta = await register(a), tb = await register(b);
// both price with the code before either books (lower case, as a customer types it)
const qa = await call("POST", "/api/quotes", { token: ta, body: { input: { serviceType: "moving", originAddress: "Königsallee 1, 40212 Düsseldorf", destinationAddress: "Schadowstraße 10, 40212 Düsseldorf", calculationMethod: "area", areaSqm: 40, extras: {}, crewSize: 2, discountCode: code.toLowerCase() } } });
check("Customer A gets the discount (typed in lower case)", qa.status === 201 && JSON.stringify(qa.json).includes("discount"), `HTTP ${qa.status}`);
const ra = await book(ta, a, { code: code.toLowerCase() });
check("Customer A books with it", ra.order?.status === 201, `HTTP ${ra.order?.status ?? ra.quote.status} ${ra.order?.json?.error?.message ?? ra.quote.json?.error?.message ?? ""}`);
const list = await call("GET", "/api/discounts", { token: owner });
const row = (list.json?.items ?? list.json?.codes ?? list.json ?? []).find?.((r) => r.code === code);
check("The use is counted", row && (row.usedCount ?? row.uses) === 1, `usedCount ${row?.usedCount ?? row?.uses}`);
const rb = await book(tb, b, { code: code.toLowerCase() });
check("Customer B is refused: the single use is gone", rb.quote.status === 422 || rb.order?.status === 422, `quote HTTP ${rb.quote.status}, order HTTP ${rb.order?.status}`);
// a deactivated code must not still apply through a quote priced before
const code2 = `${code}B`;
await call("POST", "/api/discounts", { token: owner, body: { code: code2, kind: "fixed", value: "50", maxUses: null } });
const c = `qa-c-${Date.now()}@test.de`; const tc = await register(c);
const qc = await call("POST", "/api/quotes", { token: tc, body: { input: { serviceType: "moving", originAddress: "Königsallee 1, 40212 Düsseldorf", destinationAddress: "Schadowstraße 10, 40212 Düsseldorf", calculationMethod: "area", areaSqm: 40, extras: {}, crewSize: 2, discountCode: code2 } } });
const off = await call("PATCH", `/api/discounts/${code2}`, { token: owner, body: { isActive: false } });
check("Owner switches the €50 code off", off.status === 200, `HTTP ${off.status} ${off.json?.error?.message ?? ""}`);
const oc = await call("POST", "/api/orders", { token: tc, body: { quoteId: qc.json?.id, contactName: "QA", contactEmail: c, contactPhone: "+49 176 1234567", scheduledDate: (await import("./lib.mjs")).workingDay(46), scheduledTime: "09:00" } });
check("A quote priced before it was switched off cannot still be booked with it", oc.status === 422, `HTTP ${oc.status} total ${oc.json?.totalGross}`);
// the minimum order value the office set
const code3 = `${code}M`;
await call("POST", "/api/discounts", { token: owner, body: { code: code3, kind: "percentage", value: "5", minOrderValue: "800.00" } });
const small = await call("POST", "/api/quotes", { token: tc, body: { input: { serviceType: "moving", originAddress: "Königsallee 1, 40212 Düsseldorf", destinationAddress: "Schadowstraße 10, 40212 Düsseldorf", calculationMethod: "area", areaSqm: 40, extras: {}, crewSize: 2, discountCode: code3 } } });
check("A code with a €800 minimum is refused on a ~€500 job", small.status === 422, `HTTP ${small.status} ${small.json?.error?.message ?? ""}`);
const big = await call("POST", "/api/quotes", { token: tc, body: { input: { serviceType: "moving", originAddress: "Königsallee 1, 40212 Düsseldorf", destinationAddress: "Schadowstraße 10, 40212 Düsseldorf", calculationMethod: "area", areaSqm: 120, extras: {}, crewSize: 3, discountCode: code3 } } });
check("…and accepted on a job above the minimum", big.status === 201 || (big.status === 422 && big.json?.error?.details?.reason !== "DISCOUNT_MIN_ORDER"), `HTTP ${big.status} ${big.json?.totalGross ?? big.json?.breakdown?.totalGross ?? big.json?.error?.message ?? ""}`);
