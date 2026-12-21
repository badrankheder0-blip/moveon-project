import { formatCurrency } from "@mon/core";

import { pdfPlainText } from "../../lib/pdf-brand.js";
import { createKitDocument, type GridColumn } from "../../lib/pdf-kit.js";
import { companyDetails } from "../sales-quotes/sales-quotes.service.js";
import type { ColumnType, Lang, Row } from "./datasets.js";

/**
 * A list export as a PDF on the shared letterhead (lib/pdf-kit.ts): landscape
 * A4, the title and the moment it was made, the rows as a banded table whose
 * header repeats on every page, euro sums under the money columns, and the
 * company footer with page numbers.
 */

// Arabic lists keep Western digits and day.month.year: the figures stay comparable with the Excel file.
const LOCALES: Record<Lang, string> = { de: "de-DE", en: "en-GB", ar: "de-DE", tr: "tr-TR" };

const WORDS: Record<Lang, { rows: (n: number) => string; created: string; total: string; page: (page: number, of: number) => string }> = {
  de: { rows: (n) => `${n} ${n === 1 ? "Eintrag" : "Einträge"}`, created: "Erstellt am", total: "Summe", page: (p, n) => `Seite ${p} von ${n}` },
  en: { rows: (n) => `${n} ${n === 1 ? "entry" : "entries"}`, created: "Created on", total: "Total", page: (p, n) => `Page ${p} of ${n}` },
  ar: { rows: (n) => `${n} سجل`, created: "أُنشئ في", total: "المجموع", page: (p, n) => `صفحة ${p} من ${n}` },
  tr: { rows: (n) => `${n} kayıt`, created: "Oluşturulma", total: "Toplam", page: (p, n) => `Sayfa ${p} / ${n}` },
};

export interface TablePdfInput {
  title: string;
  lang: Lang;
  columns: { key: string; label: string; type?: ColumnType }[];
  rows: Row[];
  totals?: boolean;
}

export function formatCell(value: Row[string], type: ColumnType | undefined, lang: Lang): string {
  if (value === null || value === undefined || value === "") return "";
  const locale = LOCALES[lang];
  switch (type) {
    case "money":
      // Written as the dashboard and the website write it in that language.
      // Without the Arabic LTR isolate: the PDF font has no glyph for it.
      return pdfPlainText(formatCurrency(Number(value), lang));
    case "number":
      return new Intl.NumberFormat(locale, { maximumFractionDigits: 2 }).format(Number(value));
    case "date": {
      const date = new Date(`${String(value).slice(0, 10)}T12:00:00Z`);
      return Number.isNaN(date.getTime()) ? String(value) : new Intl.DateTimeFormat(locale, { day: "2-digit", month: "2-digit", year: "numeric", timeZone: "UTC" }).format(date);
    }
    case "datetime": {
      const date = new Date(String(value));
      return Number.isNaN(date.getTime()) ? String(value) : new Intl.DateTimeFormat(locale, { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Berlin" }).format(date);
    }
    default:
      return String(value);
  }
}

export async function renderTablePdf(input: TablePdfInput): Promise<Buffer> {
  const { lang } = input;
  const words = WORDS[lang];
  const company = await companyDetails();
  const now = new Date();
  const kit = await createKitDocument({ title: input.title, number: "", company, issuedAt: now, landscape: true, pageLabel: words.page });
  kit.letterhead();
  kit.doc.y += 6;
  kit.title(input.title, words.rows(input.rows.length).toUpperCase());
  kit.paragraph(`${words.created} ${new Intl.DateTimeFormat(LOCALES[lang], { dateStyle: lang === "ar" ? "medium" : "long", timeStyle: "short", timeZone: "Europe/Berlin" }).format(now)}`, { muted: true, size: 8.5, gap: 10 });

  // A printed list leaves out columns no row fills (the Excel file keeps them all).
  const shown = input.columns.filter((column) => input.rows.some((row) => row[column.key] !== null && row[column.key] !== undefined && row[column.key] !== ""));
  const used = shown.length ? shown : input.columns;
  const rows = input.rows.map((row) => used.map((column) => formatCell(row[column.key] ?? null, column.type, lang)));
  const columns: GridColumn[] = used.map((column) => ({
    title: column.label,
    nowrap: Boolean(column.type && column.type !== "text"),
    align: column.type === "money" || column.type === "number" ? "right" : "left",
  }));
  const money = used.some((column) => column.type === "money");
  const totals = input.totals && money && input.rows.length
    ? used.map((column, index) =>
        column.type === "money"
          ? formatCell(input.rows.reduce((sum, row) => sum + (Number(row[column.key]) || 0), 0), "money", lang)
          : index === 0 ? words.total : "")
    : undefined;
  kit.grid(columns, rows, totals ? { totals } : {});
  return kit.end();
}
