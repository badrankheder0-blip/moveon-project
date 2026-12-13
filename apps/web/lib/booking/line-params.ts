/**
 * The values filled into a price line's wording ("{m3} m³ × {rate} €"),
 * written for the reader's language.
 *
 * The server sends numbers as plain decimals ("7.3", "14.00"), so a German
 * page read "14.00 €" where it writes "14,00 €". Money (rate, price, amount)
 * keeps two decimals; other figures keep what they have, up to two. Text
 * values (an item's name, a code) pass through unchanged.
 */
const NUMERIC = /^-?\d+(?:\.\d+)?$/;
const MONEY = /rate|price|amount|unit/i;

/** Latin digits in Arabic, as the rest of the site writes figures. */
const numberTag = (locale: string) => (locale === "ar" ? "ar-u-nu-latn" : locale === "tr" ? "tr-TR" : locale === "de" ? "de-DE" : "en-GB");

export function lineParams(params: Record<string, unknown> | null | undefined, locale: string): Record<string, string | number> {
  const tag = numberTag(locale);
  const out: Record<string, string | number> = {};
  for (const [key, value] of Object.entries(params ?? {})) {
    const numeric = typeof value === "number" ? Number.isFinite(value) : typeof value === "string" && NUMERIC.test(value.trim());
    if (!numeric) {
      out[key] = value === null || value === undefined ? "" : String(value);
      continue;
    }
    const n = Number(value);
    out[key] = n.toLocaleString(tag, MONEY.test(key) ? { minimumFractionDigits: 2, maximumFractionDigits: 2 } : { maximumFractionDigits: 2 });
  }
  return out;
}
