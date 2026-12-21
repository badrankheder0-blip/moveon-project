import { useCallback } from "react";

import type { Locale } from "@/lib/i18n/config";
import { useI18n } from "@/lib/i18n/provider";

/**
 * The admin dashboard's words, one dictionary per screen.
 *
 * The public site and the customer pages keep theirs in the shared catalogue
 * (lib/i18n/catalogue.ts). The dashboard has some thousand strings of its
 * own that nothing else reads, so each screen carries its dictionary next to
 * it instead of growing that file: the type below still makes a missing
 * language a compile error, and a screen's words load with the screen.
 *
 *     const TEXT = defineText({ title: { de: "Aufträge", en: "Orders", ar: "الطلبات", tr: "Siparişler" } });
 *     const tx = useText(TEXT);
 *     tx("title");
 *     tx("count", { n: 3 });   // "{n} orders" → "3 orders"
 */

export type Words = Record<Locale, string>;

export function defineText<const T extends Record<string, Words>>(text: T): T {
  return text;
}

export type TextFn<T extends Record<string, Words>> = (key: keyof T & string, values?: Record<string, string | number>) => string;

/**
 * Fills `{name}` and, for counts, `{n, plural, one {…} two {…} few {…} other {…}}`
 * (ICU style, `#` is the number). Arabic needs it: "قبل 7 ساعة", "1 طلبات"
 * and "3 شخص" were one form for every number. Categories are those of
 * Intl.PluralRules for the language (Arabic: zero, one, two, few, many,
 * other); a missing one falls back to `other`.
 */
export function fill(template: string, values?: Record<string, string | number>, locale: Locale = "de"): string {
  if (!values) return template;
  const plural = expandPlurals(template, values, locale);
  return plural.replace(/\{(\w+)\}/g, (match, name: string) => (name in values ? String(values[name]) : match));
}

function expandPlurals(template: string, values: Record<string, string | number>, locale: Locale): string {
  let out = "";
  let i = 0;
  while (i < template.length) {
    const start = template.indexOf("{", i);
    if (start < 0) break;
    const head = /^\{(\w+),\s*plural,\s*/.exec(template.slice(start));
    if (!head) {
      out += template.slice(i, start + 1);
      i = start + 1;
      continue;
    }
    // Read "cat {text}" pairs up to the closing brace.
    let j = start + head[0].length;
    const forms: Record<string, string> = {};
    while (j < template.length && template[j] !== "}") {
      const cat = /^\s*(=?\w+)\s*\{/.exec(template.slice(j));
      if (!cat) break;
      j += cat[0].length;
      const close = template.indexOf("}", j);
      if (close < 0) break;
      forms[cat[1]!] = template.slice(j, close);
      j = close + 1;
      while (template[j] === " ") j += 1;
    }
    const raw = values[head[1]!];
    const n = typeof raw === "number" ? raw : Number(raw);
    const category = Number.isFinite(n) ? new Intl.PluralRules(locale).select(n) : "other";
    const form = forms[`=${n}`] ?? forms[category] ?? forms.other ?? "";
    out += template.slice(i, start) + form.replace(/#/g, String(raw ?? ""));
    i = j + 1;
  }
  return out + template.slice(i);
}

export function useText<T extends Record<string, Words>>(text: T): TextFn<T> {
  const { locale } = useI18n();

  return useCallback((key, values) => fill(text[key]?.[locale] ?? text[key]?.de ?? key, values, text[key]?.[locale] ? locale : "de"), [text, locale]);
}
