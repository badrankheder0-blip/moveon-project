/**
 * A new invoice made from an order adds up to the order: the net lines the
 * form is filled with, plus VAT on their sum, give the order's total (or one
 * cent below it, where 19 % cannot reach the total exactly), never more.
 * Before, each line was rounded on its own and invoices missed by cents.
 */
import { call, login, register, book, check } from "./lib.mjs";

const owner = await login(process.env.OWNER_EMAIL ?? "owner@moveongo.test", process.env.OWNER_PASSWORD ?? "OwnerPass123!");
const stamp = Date.now();
const totals = [];
for (const area of [37, 58, 81, 104]) {
  const email = `prefill-${area}-${stamp}@test.de`;
  const token = await register(email);
  const { order } = await book(token, email, { area, ahead: 40 + area % 9 });
  const id = order?.json?.id;
  if (!id) {
    check(`Booking of ${area} m² for the prefill`, false, `HTTP ${order?.status}`);
    continue;
  }
  await call("PATCH", `/api/orders/${id}/status`, { token: owner, body: { status: "completed" } });
  const draft = (await call("GET", `/api/invoices/prefill?orderId=${id}`, { token: owner })).json?.draft;
  const netC = (draft?.lines ?? []).reduce((sum, line) => sum + Math.round(line.qty * line.unitNet * 100), 0);
  const grossC = netC + Math.round((netC * draft.vatRate) / 100);
  const orderC = Math.round(Number(draft?.orderTotal) * 100);
  totals.push(orderC - grossC);
  check(`${area} m²: the invoice adds up to the order (${draft?.orderTotal} €)`, grossC === orderC || grossC === orderC - 1, `invoice ${(grossC / 100).toFixed(2)} €`);
}
check("No invoice asks more than its order", totals.every((d) => d >= 0), totals.join(", "));
