import { db, schema } from "@mon/db";
import { eq, sql } from "drizzle-orm";

/**
 * The company a booking is for: what an older booking form stored with the
 * order, else the company of the business account that booked it. The planner
 * books under the account and does not copy the name onto the order, so
 * reading only the order left every business booking without its company in
 * the dashboard (list, search, job day, damage cases, exports).
 */
export const orderCompany = sql<string | null>`coalesce(nullif(${schema.orders.answers}->'company'->>'value', ''), (select u.company_name from users u where u.id = ${schema.orders.userId}))`;

/** The same for one order already loaded: for its quote, booking overview and invoice. */
export async function companyForOrder(order: { answers?: unknown; userId?: string | null; customerType?: string | null }): Promise<string | null> {
  const answered = (order.answers as { company?: { value?: string } } | null | undefined)?.company?.value?.trim();
  if (answered) return answered;
  if (!order.userId || order.customerType === "private") return null;
  const [account] = await db.select({ name: schema.users.companyName }).from(schema.users).where(eq(schema.users.id, order.userId)).limit(1);
  return account?.name?.trim() || null;
}
