/**
 * Who an invoice goes to. The planner asks the customer for their billing
 * address (or for the person who pays); the invoice is written to it, an
 * empty profile address takes it over, and no invoice is sent without an
 * address: the office adds it to a draft first (§ 14 UStG).
 */
import { call, login, register, book, check, complete, FROM, TO } from "./lib.mjs";

const owner = await login(process.env.OWNER_EMAIL ?? "owner@moveongo.test", process.env.OWNER_PASSWORD ?? "OwnerPass123!");
const stamp = Date.now();
const invoiceOf = async (orderId) => ((await call("GET", "/api/invoices", { token: owner })).json?.invoices ?? []).find((inv) => inv.orderId === orderId && inv.status !== "cancelled");

// 1. Paying themselves: the address given when booking.
{
  const email = `bill-self-${stamp}@test.de`;
  const token = await register(email);
  const { order } = await book(token, email, { ahead: 41, extra: { billing: { payer: "self", name: "QA Kunde", address: "Bebelstraße 64, 46049 Oberhausen" } } });
  const id = order?.json?.id;
  check("A booking keeps the billing address it was given", order?.status === 201, `HTTP ${order?.status}`);
  const me = (await call("GET", "/api/users/me", { token })).json;
  const profile = me?.user?.profileAddress ?? me?.profileAddress ?? null;
  check("An empty profile takes the customer's own billing address", profile?.street === "Bebelstraße" && profile?.houseNumber === "64" && profile?.zip === "46049" && profile?.city === "Oberhausen", JSON.stringify(profile));
  const detail = (await call("GET", `/api/orders/${id}`, { token: owner })).json;
  const shown = detail?.order?.billing ?? detail?.billing;
  check("The order page shows where the invoice goes", shown?.address === "Bebelstraße 64, 46049 Oberhausen", JSON.stringify(shown));
  await complete(id, owner);
  const inv = await invoiceOf(id);
  check("The invoice is addressed to it", inv?.customer?.address === "Bebelstraße 64, 46049 Oberhausen" && inv?.customer?.name === "QA Kunde", JSON.stringify(inv?.customer));
  check("…not to the job's addresses", ![FROM, TO].includes(inv?.customer?.address));
  const sent = await call("POST", `/api/invoices/${inv?.id}/send`, { token: owner, body: {} });
  check("With an address the invoice can be sent", sent.status === 200, `HTTP ${sent.status} ${sent.text.slice(0, 120)}`);
}

// 2. Someone else pays: their name and address on the invoice; the booker's profile stays empty.
{
  const email = `bill-other-${stamp}@test.de`;
  const token = await register(email);
  const { order } = await book(token, email, { ahead: 43, extra: { billing: { payer: "other", name: "Erika Mustermann", email: "erika@example.test", phone: "+49 221 4710 014", address: "Lindenstraße 5, 45127 Essen" } } });
  const id = order?.json?.id;
  await complete(id, owner);
  const inv = await invoiceOf(id);
  check("Another payer: the invoice names them", inv?.customer?.name === "Erika Mustermann", JSON.stringify(inv?.customer?.name));
  check("…at their address", inv?.customer?.address === "Lindenstraße 5, 45127 Essen", JSON.stringify(inv?.customer?.address));
  const prefill = (await call("GET", `/api/invoices/prefill?orderId=${id}`, { token: owner })).json?.draft;
  for (const [label, row] of [["draft", inv], ["prefill", prefill]]) {
    check(`Another payer: ${label} uses their email`, row?.customer?.email === "erika@example.test");
    check(`Another payer: ${label} uses their phone`, row?.customer?.phone === "+49 221 4710 014");
  }
  const me = (await call("GET", "/api/users/me", { token })).json;
  check("The payer's address does not become the booker's own", !(me?.user?.profileAddress ?? me?.profileAddress), JSON.stringify(me?.profileAddress));
}

// 3. No address (an older booking): not sent until the office adds one.
{
  const email = `bill-none-${stamp}@test.de`;
  const token = await register(email);
  const { order } = await book(token, email, { ahead: 47, extra: { billing: null } });
  const id = order?.json?.id;
  await complete(id, owner);
  const inv = await invoiceOf(id);
  check("Without any address the draft has none", inv?.status === "draft" && !inv?.customer?.address, JSON.stringify(inv?.customer?.address));
  const refused = await call("POST", `/api/invoices/${inv?.id}/send`, { token: owner, body: {}, headers: { "Accept-Language": "de" } });
  check("Sending it is refused", refused.status === 422 && refused.json?.error?.details?.reason === "INVOICE_ADDRESS_MISSING", `HTTP ${refused.status} ${refused.text.slice(0, 160)}`);
  check("…with a German reason", /Rechnungsadresse/.test(refused.json?.error?.message ?? ""), refused.json?.error?.message);
  const byHand = await call("PATCH", `/api/invoices/${inv?.id}`, { token: owner, body: { status: "sent" } });
  check("Marking it as handed over is refused as well", byHand.status === 422, `HTTP ${byHand.status}`);
  const short = await call("PATCH", `/api/invoices/${inv?.id}/address`, { token: owner, body: { address: "Köln" } });
  check("A too short address is refused", short.status === 422 && short.json?.error?.code === "VALIDATION_FAILED", `HTTP ${short.status}`);
  const stranger = await call("PATCH", `/api/invoices/${inv?.id}/address`, { token, body: { address: "Hohe Straße 10, 50667 Köln" } });
  check("A customer cannot change the invoice address", stranger.status === 403 || stranger.status === 404, `HTTP ${stranger.status}`);
  const added = await call("PATCH", `/api/invoices/${inv?.id}/address`, { token: owner, body: { address: "Hohe Straße 10, 50667 Köln" } });
  check("The office adds the address to the draft", added.status === 200 && added.json?.invoice?.customer?.address === "Hohe Straße 10, 50667 Köln", `HTTP ${added.status}`);
  const sent = await call("POST", `/api/invoices/${inv?.id}/send`, { token: owner, body: {} });
  check("…and then sends it", sent.status === 200, `HTTP ${sent.status}`);
  const again = await call("PATCH", `/api/invoices/${inv?.id}/address`, { token: owner, body: { address: "Andere Straße 1, 50667 Köln" } });
  check("A sent invoice's address can no longer be changed", again.status === 422, `HTTP ${again.status}`);
}
