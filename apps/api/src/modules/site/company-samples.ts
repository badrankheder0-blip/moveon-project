import { db, schema } from "@mon/db";
import { inArray } from "drizzle-orm";

/**
 * Example values the company data started with. Customers see these on
 * invoices, order PDFs, the imprint and the transfer details, so while one is
 * still in place the owner is told on every dashboard page.
 */
const SAMPLES: Record<string, RegExp> = {
  "company.iban": /^DE89\s?3704\s?0044\s?0532\s?0130\s?00$/i,
  "company.address": /musterstra(ß|ss)e/i,
  "contact.address": /musterstra(ß|ss)e/i,
  "company.managingDirector": /\b(beispiel|mustermann)\b/i,
  "company.phone": /^\+49 30 123456$/,
  "contact.phone": /^\+49 30 123456$/,
  "company.vatId": /^DE123456789$/i,
};

/** The setting keys that still hold an example value. */
export async function companySampleKeys(): Promise<string[]> {
  const rows = await db
    .select({ key: schema.siteSettings.key, value: schema.siteSettings.value })
    .from(schema.siteSettings)
    .where(inArray(schema.siteSettings.key, Object.keys(SAMPLES)));
  return rows.filter((row) => SAMPLES[row.key]!.test(row.value.trim())).map((row) => row.key);
}
