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

/**
 * The same refusals by their reason code. The API translates its messages
 * (Accept-Language), so in Arabic "This discount code needs a larger order."
 * arrived in Arabic, matched nothing above, and the whole price failed
 * ("Price could not be calculated") with Continue locked.
 */
const REASONS: Record<string, MessageKey> = {
  DISCOUNT_INVALID: "plan.review.discountInvalid",
  DISCOUNT_NOT_YET: "plan.review.discountNotYet",
  DISCOUNT_EXPIRED: "plan.review.discountExpired",
  DISCOUNT_USED_UP: "plan.review.discountUsedUp",
  DISCOUNT_EMAIL: "plan.review.discountEmail",
  DISCOUNT_MIN_ORDER: "plan.review.discountMinOrder",
};

function keyOf(message: string | undefined, details: unknown): MessageKey | undefined {
  const reason = (details as { reason?: unknown } | undefined)?.reason;
  return (typeof reason === "string" ? REASONS[reason] : undefined) ?? (message ? MESSAGES[message] : undefined);
}

/** True when the server refused the discount code itself (not the price). */
export function isDiscountRefusal(message: string | undefined, details?: unknown): boolean {
  return Boolean(keyOf(message, details));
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
  const key = keyOf(message, details);
  if (!key) return null;
  if (key === "plan.review.discountMinOrder") {
    const min = Number.parseFloat(String((details as { minOrderValue?: string } | undefined)?.minOrderValue ?? ""));
    return t(key, { values: { amount: Number.isFinite(min) ? formatCurrency(min) : "—" } });
  }
  return t(key);
}
