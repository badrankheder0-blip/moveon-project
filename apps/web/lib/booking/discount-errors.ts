import type { MessageKey } from "@/lib/i18n/catalogue";

/**
 * The server's discount-code refusals, in the customer's language.
 *
 * The API answers these in English (422 with a fixed sentence), and the
 * planner showed that sentence as it came, so a customer booking in German,
 * Arabic or Turkish read "This discount code has expired." in English.
 */
const MESSAGES: Record<string, MessageKey> = {
  "This discount code is not valid.": "plan.review.discountInvalid",
  "This discount code is not active yet.": "plan.review.discountNotYet",
  "This discount code has expired.": "plan.review.discountExpired",
  "This discount code has reached its usage limit.": "plan.review.discountUsedUp",
  "This discount code is not valid for this email address.": "plan.review.discountEmail",
  "This discount code needs a larger order.": "plan.review.discountMinOrder",
};

/** True when the server refused the discount code itself (not the price). */
export function isDiscountRefusal(message: string | undefined): boolean {
  return Boolean(message && MESSAGES[message]);
}

type Translate = (key: MessageKey, options?: { values?: Record<string, string | number> }) => string;

/**
 * The translated refusal, or null when the message is none the planner
 * translates. Also covers the address lookup being down (503), which the
 * price step meets first.
 */
export function discountErrorText(
  message: string | undefined,
  details: unknown,
  t: Translate,
  formatCurrency: (amount: number) => string,
  code?: string,
): string | null {
  if (code === "SERVICE_UNAVAILABLE") return t("plan.error.lookupUnavailable");
  const key = message ? MESSAGES[message] : undefined;
  if (!key) return null;
  if (key === "plan.review.discountMinOrder") {
    const min = Number.parseFloat(String((details as { minOrderValue?: string } | undefined)?.minOrderValue ?? ""));
    return t(key, { values: { amount: Number.isFinite(min) ? formatCurrency(min) : "—" } });
  }
  return t(key);
}
