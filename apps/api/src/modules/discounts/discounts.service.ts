import { env } from "@mon/config";
import { fromInstant, toCalendarDate, toInstant } from "@mon/core";
import { db, schema } from "@mon/db";
import { desc, eq, isNotNull, sql } from "drizzle-orm";

import { AppError } from "../../lib/errors.js";

const { discountCodes, orders } = schema;

/** Any Drizzle executor: the pool, or an open transaction. */
type Executor = typeof db | Parameters<Parameters<typeof db.transaction>[0]>[0];

export const normaliseEmail = (email: string) => email.trim().toLowerCase();

/** The audience as stored: trimmed, lower-case, unique, no blanks. */
export function normaliseAudience(emails: readonly string[]): string[] {
  return [...new Set(emails.map(normaliseEmail).filter(Boolean))];
}

/**
 * Whether a booking under `email` may use a code limited to `audience`.
 * An empty audience is everyone's.
 */
export function audienceAllows(audience: readonly string[] | null | undefined, email: string | null | undefined): boolean {
  const list = normaliseAudience(audience ?? []);
  if (list.length === 0) return true;
  return Boolean(email && list.includes(normaliseEmail(email)));
}

/**
 * Refuses a code the office limited to other customers.
 *
 * Kept apart from the quote's own checks (active, dates, uses) because the
 * email is not always known when a price is shown: an anonymous visitor gets
 * an estimate, and the booking — which always carries the contact email — is
 * where a restricted code is finally enforced.
 */
/**
 * Takes one use of a code for a booking, inside the booking's transaction.
 *
 * The quote checked the code when it was priced, but a quote lives for hours:
 * the code could be switched off, run out or expire in between, and the
 * counter looked the code up as typed, so "summer10" never counted against
 * SUMMER10's limit. Everything is checked again here on the row, locked, and
 * the use is counted under the code's own spelling. Returns that spelling.
 */
export async function claimDiscountUse(executor: Executor, code: string, email: string | null | undefined): Promise<string> {
  const normalized = code.trim().toUpperCase();
  const [row] = await executor
    .select()
    .from(discountCodes)
    .where(eq(discountCodes.code, normalized))
    .for("update")
    .limit(1);
  const now = new Date();

  if (!row || !row.isActive) throw AppError.unprocessable("This discount code is not valid.", { reason: "DISCOUNT_INVALID" });
  if (row.validFrom && row.validFrom > now) throw AppError.unprocessable("This discount code is not active yet.", { reason: "DISCOUNT_NOT_YET" });
  if (row.validUntil && row.validUntil < now) throw AppError.unprocessable("This discount code has expired.", { reason: "DISCOUNT_EXPIRED" });
  if (row.maxUses !== null && row.usedCount >= row.maxUses) {
    throw AppError.unprocessable("This discount code has reached its usage limit.", { reason: "DISCOUNT_USED_UP" });
  }
  if (!audienceAllows(row.audience, email)) {
    throw AppError.unprocessable("This discount code is not valid for this email address.", { reason: "DISCOUNT_EMAIL" });
  }

  await executor
    .update(discountCodes)
    .set({ usedCount: sql`${discountCodes.usedCount} + 1` })
    .where(eq(discountCodes.code, normalized));
  return normalized;
}

export function endOfDay(date: string): Date {
  return new Date(toInstant(toCalendarDate(date), "23:59", env.BUSINESS_TIMEZONE).getTime() + 59_999);
}

export function calendarDateOf(instant: Date | null): string | null {
  return instant ? fromInstant(instant, env.BUSINESS_TIMEZONE) : null;
}

/** Every code, with how many orders used it — the prototype's "Used" column. */
export async function listCodesWithUses() {
  const [codes, uses] = await Promise.all([
    db.select().from(discountCodes).orderBy(desc(discountCodes.createdAt)),
    db
      .select({ code: sql<string>`upper(${orders.discountCode})`, n: sql<number>`count(*)::int` })
      .from(orders)
      .where(isNotNull(orders.discountCode))
      .groupBy(sql`upper(${orders.discountCode})`),
  ]);

  const byCode = new Map(uses.map((row) => [row.code, Number(row.n)]));

  return codes.map((row) => ({
    ...row,
    validUntilDate: calendarDateOf(row.validUntil),
    uses: Math.max(byCode.get(row.code) ?? 0, row.usedCount),
  }));
}

/** Whether a code has ever been redeemed: such a code is switched off, not deleted. */
export async function codeWasUsed(executor: Executor, code: string): Promise<boolean> {
  const [row] = await executor.select({ usedCount: discountCodes.usedCount }).from(discountCodes).where(eq(discountCodes.code, code)).limit(1);
  if (row && row.usedCount > 0) return true;
  const [order] = await executor
    .select({ id: orders.id })
    .from(orders)
    .where(sql`upper(${orders.discountCode}) = ${code}`)
    .limit(1);
  return Boolean(order);
}
