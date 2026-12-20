import { db, schema } from "@mon/db";
import { like } from "drizzle-orm";

/**
 * Company details written once, in Settings → Company, and shown wherever a
 * text names them: the imprint, the privacy notice and the cookie page carry
 * `{{company.address}}` and the like instead of an address of their own, so
 * the legal pages can never disagree with each other or with the invoices.
 */
export const COMPANY_TOKENS = [
  "company.name",
  "company.legalForm",
  "company.address",
  "company.phone",
  "company.email",
  "company.register",
  "company.vatId",
  "company.managingDirector",
] as const;

/** What an empty detail reads as: honest, and easy to spot before going live. */
const MISSING: Record<string, string> = {
  de: "noch einzutragen",
  en: "to be completed",
  ar: "يُستكمل لاحقاً",
  tr: "tamamlanacak",
};

const TOKEN = /\{\{\s*(company\.[A-Za-z]+)\s*\}\}/g;

export async function companyValues(): Promise<Map<string, string>> {
  const rows = await db
    .select({ key: schema.siteSettings.key, value: schema.siteSettings.value })
    .from(schema.siteSettings)
    .where(like(schema.siteSettings.key, "company.%"));
  const values = new Map<string, string>();
  for (const row of rows) {
    const value = typeof row.value === "string" ? row.value : row.value == null ? "" : String(row.value);
    values.set(row.key, value.trim());
  }
  // The name the brand settings carry, if the company one is still empty.
  return values;
}

/** Fills every `{{company.…}}` in the sections; leaves texts without one untouched. */
export function fillCompanyTokens(
  sections: Record<string, Record<string, string>>,
  values: Map<string, string>,
  locale: string,
): Record<string, Record<string, string>> {
  const missing = MISSING[locale] ?? MISSING.de!;
  for (const slots of Object.values(sections)) {
    for (const [slot, text] of Object.entries(slots)) {
      if (!text.includes("{{")) continue;
      slots[slot] = text.replace(TOKEN, (_all, key: string) => values.get(key) || missing);
    }
  }
  return sections;
}
