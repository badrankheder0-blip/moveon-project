import { createRequire } from "node:module";

import { formatCurrency, lineParams, type Locale } from "@mon/core";

// The review and the PDF use the same checked-in translations. Node caches
// just the requested locale. The API image includes these alongside the logo.
const loadMessages = createRequire(import.meta.url);
const totals = {
  de: { total: "Gesamt (inkl. MwSt.)", net: "darin Nettobetrag", vat: "darin {rate} % MwSt.", deposit: "Anzahlung bei Buchung" },
  en: { total: "Total (incl. VAT)", net: "Net amount", vat: "VAT included ({rate}%)", deposit: "Deposit on booking" },
  ar: { total: "الإجمالي شامل الضريبة", net: "المبلغ الصافي", vat: "ضريبة القيمة المضافة المشمولة ({rate}%)", deposit: "الدفعة الأولى عند الحجز" },
  tr: { total: "Toplam (KDV dahil)", net: "Net tutar", vat: "Dahil olan KDV (%{rate})", deposit: "Rezervasyonda ön ödeme" },
};

export function planCopy(locale: Locale) {
  const messages: Record<string, string> = loadMessages(`../../../../web/lib/i18n/messages/${locale}.json`);
  const tag = locale === "ar" ? "ar-u-nu-latn" : locale;
  const labels = totals[locale];

  function line(key: string, params: Record<string, unknown>, amount: string) {
    const values = lineParams(params, locale);
    const fill = (template: string | undefined) =>
      template?.replace(/\{(\w+)\}/g, (match, name: string) => String(values[name] ?? match)) ?? "";
    // Names, codes and rate information come from the stored breakdown.
    const own = typeof params.label === "string" ? params.label.trim() : "";
    const label = own || fill(messages[key]).replace(/\s*·?\s*\{\w+\}/g, "") || messages["line.custom"]!;
    const km = Number.parseFloat(String(params.km ?? ""));
    if ((key === "line.travel" || key === "line.travel_long_distance") && Number.isFinite(km) && params.rate != null) {
      values.km = km.toLocaleString(tag, { maximumFractionDigits: 1 });
      values.rate = formatCurrency(String(params.rate), locale);
      values.amount = formatCurrency(amount, locale);
      return { label, detail: fill(messages["plan.review.travelCalc"]) };
    }
    const detail = fill(messages[`${key}.caption`]);
    return { label, detail: /\{\w+\}/.test(detail) ? "" : detail };
  }

  return {
    ...labels,
    vat: (rate: number) => labels.vat.replace("{rate}", rate.toLocaleString(tag)),
    line,
  };
}
