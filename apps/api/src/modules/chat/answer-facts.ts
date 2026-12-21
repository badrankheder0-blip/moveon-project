import { formatCurrency, type Locale } from "@mon/core";
import { db, schema } from "@mon/db";
import { asc, eq } from "drizzle-orm";

import { getRules } from "../availability/availability.service.js";
import { cancellationPolicy } from "../orders/orders.service.js";
import { loadRateCard } from "../quotes/quotes.service.js";
import { companyValues } from "../site/company-tokens.js";
import { ensureDefaultZones } from "../zones/zone-match.js";

/**
 * The assistant's answers name terms the office sets in the dashboard: the
 * cancellation window and fee, the deposit, the lead time, the service
 * areas, the contact details. Written into the answer as `{{cancel.hours}}` and the like, they
 * are filled from the settings when the answer is sent, so the chat can never
 * promise terms the booking itself no longer has.
 */
const TOKEN = /\{\{\s*([a-z]+\.[A-Za-z]+)\s*\}\}/g;

const LOCALES = new Set(["de", "en", "ar", "tr"]);

export async function fillAnswerFacts(text: string, locale: string): Promise<string> {
  if (!text.includes("{{")) return text;
  const lang = (LOCALES.has(locale) ? locale : "de") as Locale;
  // A FAQ may be the first page visited, before the map has initialised
  // service areas. Respect deliberately empty or disabled coverage too.
  if (/\{\{\s*zones\.list\s*\}\}/.test(text)) await ensureDefaultZones().catch(() => undefined);
  const [company, policy, rates, rules, zones, services] = await Promise.all([
    companyValues(),
    cancellationPolicy(),
    loadRateCard().catch(() => null),
    getRules().catch(() => null),
    db
      .select({ name: schema.serviceZones.name })
      .from(schema.serviceZones)
      .where(eq(schema.serviceZones.isActive, true))
      .orderBy(asc(schema.serviceZones.sortOrder), asc(schema.serviceZones.name))
      .catch(() => []),
    db
      .select({ name: schema.services.name })
      .from(schema.services)
      .where(eq(schema.services.isActive, true))
      .orderBy(asc(schema.services.sortOrder))
      .catch(() => []),
  ]);
  const list = (items: string[]) => new Intl.ListFormat(lang, { type: "conjunction" }).format(items);
  const number = (value: number) => new Intl.NumberFormat(lang === "ar" ? "ar-u-nu-latn" : lang).format(value);
  const unavailable = {
    de: "Bitte fragen Sie uns nach der aktuellen Verfügbarkeit",
    en: "Please contact us to confirm availability",
    ar: "تواصل معنا للتأكد من التوفر",
    tr: "Uygunluğu doğrulamak için lütfen bize ulaşın",
  }[lang];
  const facts = new Map<string, string>([
    ["cancel.hours", number(policy.freeHours)],
    ["cancel.fee", formatCurrency(policy.fee, lang)],
    // "20 %", "20%", "%20" — each language writes a share its own way.
    ...(rates
      ? ([["deposit.percent", new Intl.NumberFormat(lang === "ar" ? "ar-u-nu-latn" : lang, { style: "percent", maximumFractionDigits: 2 }).format(rates.depositPercent / 100)]] as [string, string][])
      : []),
    ...(rules ? ([["lead.hours", number(rules.minLeadTimeHours)]] as [string, string][]) : []),
    // The service areas as the office drew them under Gebiete.
    ["zones.list", list(zones.map((zone) => zone.name).filter(Boolean)) || unavailable],
    ["services.list", list(services.map((service) => {
      const names = service.name as Record<string, string> | null;
      return names?.[lang] || names?.de || "";
    }).filter(Boolean)) || unavailable],
  ]);
  return text.replace(TOKEN, (all, key: string) => facts.get(key) ?? (company.get(key) || all));
}
