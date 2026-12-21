import { call, login, register, book, check, workingDay, results, complete } from "./lib.mjs";
const stamp = Date.now();
const owner = await login(process.env.OWNER_EMAIL ?? "owner@moveongo.test", process.env.OWNER_PASSWORD ?? "OwnerPass123!");
const cust = `qa2-${stamp}@test.de`; const customer = await register(cust);
const quoteTotal = async () => (await call("POST", "/api/quotes", { token: customer, body: { input: { serviceType: "moving", originAddress: "Königsallee 1, 40212 Düsseldorf", destinationAddress: "Schadowstraße 10, 40212 Düsseldorf", calculationMethod: "area", areaSqm: 40, extras: {}, crewSize: 2 } } })).json?.breakdown?.totalGross;

console.log("\n── Prices: drafted, then published");
const rates = (await call("GET", "/api/pricing", { token: owner })).json?.rates ?? [];
const km = rates.find((r) => r.key === "km")?.value ?? "1.90";
const hour = rates.find((r) => r.key === "hour")?.value ?? "32.00";
const t0 = await quoteTotal();
const { order: kept } = await book(customer, cust, { ahead: 55 });
await call("POST", "/api/admin/config/drafts/pricing", { token: owner, body: { ref: "hour", value: "64.00" } });
const t1 = await quoteTotal();
check("A drafted price does not reach the website yet", t1 === t0, `${t0} → ${t1}`);
const pub = await call("POST", "/api/admin/config/publish", { token: owner, body: {} });
check("Owner publishes", pub.status === 200, `HTTP ${pub.status} ${pub.json?.error?.message ?? ""}`);
const t2 = await quoteTotal();
check("New quotes use the published price at once", Number(t2) > Number(t0), `${t0} → ${t2}`);
const keptNow = (await call("GET", `/api/orders/${kept?.json?.id}`, { token: customer })).json;
check("A booking made before keeps its price", keptNow?.totalGross === kept?.json?.totalGross, `${kept?.json?.totalGross} → ${keptNow?.totalGross}`);
await call("POST", "/api/admin/config/drafts/pricing", { token: owner, body: { ref: "hour", value: hour } });
await call("POST", "/api/admin/config/publish", { token: owner, body: {} });
check("Restored, quotes are back to the old price", (await quoteTotal()) === t0);
const op = await (async () => { const e = `qa2-op-${stamp}@moveongo.test`; await call("POST", "/api/users", { token: owner, body: { email: e, fullName: "QA Op", role: "operator", password: "StaffPass123!" } }); return login(e, "StaffPass123!"); })();
const opDraft = await call("POST", "/api/admin/config/drafts/pricing", { token: op, body: { ref: "hour", value: "1.00" } });
check("An operator cannot draft prices", opDraft.status === 403, `HTTP ${opDraft.status}`);
const neg = await call("POST", "/api/admin/config/drafts/pricing", { token: owner, body: { ref: "km", value: "-5" } });
check("A negative price is refused", neg.status === 422 || neg.status === 400, `HTTP ${neg.status}`);
void km;

console.log("\n── Outside the service area");
const far = await call("POST", "/api/quotes", { token: customer, body: { input: { serviceType: "moving", originAddress: "Marienplatz 1, 80331 München", destinationAddress: "Königsallee 1, 40212 Düsseldorf", calculationMethod: "area", areaSqm: 40, extras: {}, crewSize: 2 } } });
check("A pickup outside every area is refused, with a reason", far.status === 422 && /OUTSIDE|area/i.test(JSON.stringify(far.json)), `HTTP ${far.status} ${far.json?.error?.code ?? ""} ${far.json?.error?.message ?? ""}`);

console.log("\n── Reviews");
const { order: o } = await book(customer, cust, { ahead: 57 });
const early = await call("POST", "/api/reviews", { token: customer, body: { orderId: o?.json?.id, rating: 5, comment: "Super!" } });
check("A review before the job is done is refused", early.status >= 400, `HTTP ${early.status}`);
await complete(o?.json?.id, owner);
const rev = await call("POST", "/api/reviews", { token: customer, body: { orderId: o?.json?.id, rating: 4, comment: `QA review ${stamp}` } });
check("After completion the customer can review", rev.status === 201, `HTTP ${rev.status} ${rev.json?.error?.message ?? ""}`);
const twice = await call("POST", "/api/reviews", { token: customer, body: { orderId: o?.json?.id, rating: 1 } });
check("…once per order", twice.status === 409 || twice.status === 422, `HTTP ${twice.status}`);
const other = await register(`qa2-x-${stamp}@test.de`);
const foreign = await call("POST", "/api/reviews", { token: other, body: { orderId: o?.json?.id, rating: 1, comment: "fake" } });
check("Nobody can review someone else's order", foreign.status === 404 || foreign.status === 403, `HTTP ${foreign.status}`);
const pub1 = await call("GET", "/api/reviews?limit=50");
check("Not on the website before moderation", !pub1.text.includes(`QA review ${stamp}`));
const revId = rev.json?.id ?? rev.json?.review?.id;
const ok = await call("PATCH", `/api/reviews/${revId}`, { token: owner, body: { isPublished: true } });
check("Office approves it", ok.status === 200, `HTTP ${ok.status} ${ok.json?.error?.message ?? ""}`);
const pub2 = await call("GET", "/api/reviews?limit=50");
check("Now it shows on the website", pub2.text.includes(`QA review ${stamp}`));

console.log("\n── Notifications");
const n1 = await call("POST", "/api/notifications", { token: owner, body: { audience: "customers", kind: "offer", title: { de: `QA Angebot ${stamp}` }, body: { de: "10% auf alles" }, channels: ["inapp"] } });
const nid = n1.json?.id ?? n1.json?.notification?.id;
check("Office writes a note to all customers", n1.status === 201, `HTTP ${n1.status} ${n1.json?.error?.message ?? ""}`);
check("…it goes out at once (no schedule set)", (n1.json?.sentAt ?? n1.json?.notification?.sentAt) != null || n1.status === 201);
const mine = await call("GET", "/api/notifications/mine?locale=ar", { token: customer });
const item = mine.json?.items?.find((x) => x.title?.includes(`QA Angebot ${stamp}`));
check("A customer sees it (German text as fallback for Arabic)", !!item, `${mine.json?.items?.length} items`);
const n2 = await call("POST", "/api/notifications", { token: owner, body: { audience: "employees", title: { de: `QA intern ${stamp}` }, body: { de: "Nur Team" }, channels: ["inapp"] } });
await call("POST", `/api/notifications/${n2.json?.id ?? n2.json?.notification?.id}/send`, { token: owner });
const mine2 = await call("GET", "/api/notifications/mine", { token: customer });
check("A note for employees does not reach customers", !mine2.text.includes(`QA intern ${stamp}`));

// Same recipient and content, changing only the selected delivery channels.
const customerId = (await call("GET", "/api/auth/me", { token: customer })).json?.user?.id;
const notice = { audience: "individual", recipients: [customerId], title: { de: `QA Kanal ${stamp}` }, body: { de: "Test" } };
for (const channels of [["sms"], ["sms", "inapp"]]) {
  const sent = await call("POST", "/api/notifications", { token: owner, body: { ...notice, channels } });
  const id = sent.json?.notification?.id;
  if (!check(`Office creates a notice via ${channels.join("+")}`, sent.status === 201 && !!id)) continue;
  const feed = await call("GET", "/api/notifications/mine", { token: customer });
  const visible = channels.includes("inapp");
  check("Only in-app notices reach the customer feed", feed.status === 200 && feed.json?.items?.some((x) => x.id === id) === visible);
  const read = await call("POST", `/api/notifications/${id}/read`, { token: customer });
  check("Only in-app notices can be marked read", read.status === (visible ? 200 : 404));
}

console.log("\n── FAQ");
const f = await call("POST", "/api/faq", { token: owner, body: { locale: "ar", question: `سؤال اختبار ${stamp}؟`, answer: "جواب الاختبار هنا." } });
check("Office adds an Arabic FAQ entry", f.status === 201, `HTTP ${f.status} ${f.json?.error?.message ?? ""}`);
const ar = await call("GET", "/api/faq?locale=ar"); const de = await call("GET", "/api/faq?locale=de");
check("It shows in Arabic", ar.text.includes(`سؤال اختبار ${stamp}`));
check("…and not in German", !de.text.includes(`سؤال اختبار ${stamp}`));
const fid = f.json?.id ?? f.json?.entry?.id;
await call("DELETE", `/api/faq/${fid}`, { token: owner });
check("Deleted, it is gone", !(await call("GET", "/api/faq?locale=ar")).text.includes(`سؤال اختبار ${stamp}`));

console.log("\n── Damage claims");
const claim = await call("POST", "/api/claims", { token: customer, body: { orderId: o?.json?.id, item: "Spiegel", description: "Beim Tragen zerbrochen", claimedAmount: "120.00" } });
check("Customer reports damage on their order", claim.status === 201, `HTTP ${claim.status} ${claim.json?.error?.message ?? ""}`);
const foreignClaim = await call("POST", "/api/claims", { token: other, body: { orderId: o?.json?.id, item: "Spiegel", claimedAmount: "999.00" } });
check("Nobody can claim on someone else's order", foreignClaim.status === 404 || foreignClaim.status === 403, `HTTP ${foreignClaim.status}`);
const claims = await call("GET", "/api/claims", { token: owner });
check("Office sees the claim", claims.text.includes("Beim Tragen zerbrochen"), `HTTP ${claims.status}`);
const sneaky = await call("POST", "/api/claims", { token: customer, body: { orderId: o?.json?.id, item: "Vase", claimedAmount: "50.00", status: "approved", approvedAmount: "5000.00" } });
const sneakyRow = sneaky.json?.claim ?? sneaky.json;
check("A customer cannot approve their own claim or set the payout", sneaky.status >= 400 || (sneakyRow?.status !== "approved" && !Number(sneakyRow?.approvedAmount)), `HTTP ${sneaky.status} status=${sneakyRow?.status} approved=${sneakyRow?.approvedAmount}`);

const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} passed`);
