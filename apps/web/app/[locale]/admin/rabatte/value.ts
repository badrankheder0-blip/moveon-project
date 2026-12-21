export type DiscountKind = "percentage" | "fixed";

/** Only strip one matching unit. Removing arbitrary characters can turn -10 or 1e2 into a positive discount. */
export function discountAmount(text: string, kind: DiscountKind): string | null {
  const value = text.trim().replace(kind === "percentage" ? /\s*%$/ : /^€\s*|\s*€$/, "").replace(",", ".");
  return /^\d{1,6}(\.\d{1,2})?$/.test(value) && Number(value) > 0 ? value : null;
}
