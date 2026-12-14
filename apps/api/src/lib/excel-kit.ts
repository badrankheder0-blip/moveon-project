import ExcelJS from "exceljs";

import { loadPdfBrandLogo } from "./pdf-brand.js";

/**
 * One look for every Excel file the dashboard hands out: the logo and the
 * document's title over a thin red rule, real Excel tables (header row,
 * filter buttons, banded rows, a totals row that sums), typed cells (dates,
 * euros, numbers) so the figures stay figures, a frozen header, print setup
 * (landscape, fit to width, repeated header, page numbers) and the company's
 * details at the foot.
 */

export type KitLang = "de" | "en" | "ar" | "tr";
export type KitColumnType = "text" | "money" | "number" | "date" | "datetime";

export interface KitColumn {
  key: string;
  label: string;
  type?: KitColumnType;
  /** Width in characters; measured from the content when left out. */
  width?: number;
}

export type KitRow = Record<string, string | number | Date | null | undefined>;

export interface KitCompanyLine {
  name: string;
  address?: string | null;
  email?: string | null;
  phone?: string | null;
  vatId?: string | null;
}

const INK = "FF1D2220";
const MUTED = "FF6B716D";
const RED = "FFD71635";
const PANEL = "FFF6F7F4";
const RULE = "FFE4E6E0";
const FONT = "Arial";

const LOCALES: Record<KitLang, string> = { de: "de-DE", en: "en-GB", ar: "ar-DE", tr: "tr-TR" };
const DATE_FORMATS: Record<KitLang, string> = { de: 'dd"."mm"."yyyy', en: "dd/mm/yyyy", ar: "dd/mm/yyyy", tr: 'dd"."mm"."yyyy' };
export const EURO_FORMAT = '#,##0.00 "€";[Red]-#,##0.00 "€"';

const WORDS: Record<KitLang, { total: string; empty: string; created: string; page: string; of: string }> = {
  de: { total: "Summe", empty: "Keine Einträge.", created: "Erstellt am", page: "Seite", of: "von" },
  en: { total: "Total", empty: "No entries.", created: "Created on", page: "Page", of: "of" },
  ar: { total: "المجموع", empty: "لا توجد سجلات.", created: "أُنشئ في", page: "صفحة", of: "من" },
  tr: { total: "Toplam", empty: "Kayıt yok.", created: "Oluşturulma", page: "Sayfa", of: "/" },
};

export function numberFormatOf(type: KitColumnType, lang: KitLang): string {
  return type === "money" ? EURO_FORMAT : type === "number" ? "#,##0.##" : type === "date" ? DATE_FORMATS[lang] : type === "datetime" ? `${DATE_FORMATS[lang]} hh:mm` : "@";
}

export function typedCell(value: KitRow[string], type: KitColumnType): ExcelJS.CellValue {
  if (value === null || value === undefined || value === "") return null;
  if (value instanceof Date) return value;
  if (type === "money" || type === "number") {
    const number = Number(value);
    return Number.isFinite(number) ? number : String(value);
  }
  if (type === "date" || type === "datetime") {
    const date = new Date(type === "date" && /^\d{4}-\d{2}-\d{2}$/.test(String(value)) ? `${value}T00:00:00Z` : String(value));
    if (Number.isNaN(date.getTime())) return String(value);
    // Excel has no time zones: a moment is written as the Berlin wall clock.
    return type === "datetime" ? berlinWallClock(date) : date;
  }
  return String(value);
}

const BERLIN = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Berlin", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" });

function berlinWallClock(date: Date): Date {
  const part = Object.fromEntries(BERLIN.formatToParts(date).map((piece) => [piece.type, piece.value]));
  return new Date(Date.UTC(Number(part.year), Number(part.month) - 1, Number(part.day), Number(part.hour), Number(part.minute), Number(part.second)));
}

const safeSheetName = (name: string) => name.replace(/[\\/*?:[\]]/g, " ").trim().slice(0, 31) || "Daten";
const tableName = (name: string) => `T_${name.normalize("NFKD").replace(/[^A-Za-z0-9]/g, "_").slice(0, 40) || "Daten"}`;

export interface BrandedBook {
  book: ExcelJS.Workbook;
  /**
   * A sheet with the letterhead (logo, title, subtitle) in rows 1–4; content
   * starts at row 6. `columns` is how many columns the header spans.
   */
  sheet(name: string, input: { title: string; subtitle?: string; columns: number; landscape?: boolean }): ExcelJS.Worksheet;
  /**
   * A real Excel table at `startRow`: header with filter buttons, banded rows,
   * optional totals row that sums the money columns. Returns the next free row.
   */
  table(sheet: ExcelJS.Worksheet, startRow: number, columns: KitColumn[], rows: KitRow[], options?: { totals?: boolean; name?: string; freeze?: boolean }): number;
  /** Label / value pairs in a soft panel (an invoice's facts). Returns the next free row. */
  facts(sheet: ExcelJS.Worksheet, startRow: number, pairs: [string, ExcelJS.CellValue, KitColumnType?][], span: number): number;
  /** A small uppercase section heading with a hairline under it. Returns the next free row. */
  heading(sheet: ExcelJS.Worksheet, row: number, text: string, span: number): number;
  /** Totals under a table: label in the second-to-last column, euros in the last. Returns the next free row. */
  summary(sheet: ExcelJS.Worksheet, row: number, lines: { label: string; value: number; strong?: boolean }[], span: number): number;
  /** A line of text across the sheet (a note). Returns the next free row. */
  note(sheet: ExcelJS.Worksheet, row: number, text: string, span: number, options?: { bold?: boolean; colour?: string }): number;
  /**
   * The company's details under the content, and the file as bytes. A file
   * meant to be filled in and read back (an import template) leaves the
   * footer line out, so only the table is under the header.
   */
  finish(options?: { footer?: boolean }): Promise<Buffer>;
}

export async function brandedWorkbook(input: { lang: KitLang; company: KitCompanyLine; creator?: string }): Promise<BrandedBook> {
  const { lang, company } = input;
  const rtl = lang === "ar";
  const words = WORDS[lang];
  const logo = await loadPdfBrandLogo();
  const book = new ExcelJS.Workbook();
  book.creator = input.creator ?? company.name;
  book.company = company.name;
  book.created = new Date();
  book.calcProperties.fullCalcOnLoad = true;
  const logoId = logo ? book.addImage({ buffer: logo as unknown as ExcelJS.Buffer, extension: "png" }) : null;
  const sheets: { sheet: ExcelJS.Worksheet; span: number }[] = [];
  const created = new Intl.DateTimeFormat(LOCALES[lang], { dateStyle: "long", timeStyle: "short", timeZone: "Europe/Berlin" }).format(new Date());

  const base = (cell: ExcelJS.Cell, font: Partial<ExcelJS.Font> = {}) => {
    cell.font = { name: FONT, size: 10, color: { argb: INK }, ...font };
    cell.alignment = { vertical: "middle", horizontal: rtl ? "right" : "left", readingOrder: rtl ? "rtl" : "ltr", ...cell.alignment };
  };

  const kit: BrandedBook = {
    book,

    sheet(name, { title, subtitle, columns, landscape = true }) {
      const sheet = book.addWorksheet(safeSheetName(name), {
        views: [{ showGridLines: false, rightToLeft: rtl }],
        properties: { defaultRowHeight: 18 },
        pageSetup: {
          paperSize: 9,
          orientation: landscape ? "landscape" : "portrait",
          fitToPage: true,
          fitToWidth: 1,
          fitToHeight: 0,
          margins: { left: 0.4, right: 0.4, top: 0.5, bottom: 0.6, header: 0.2, footer: 0.25 },
        },
        headerFooter: {
          oddFooter: `&L&8${company.name.replace(/&/g, "&&")}&R&8${words.page} &P ${words.of} &N`,
        },
      });
      const span = Math.max(columns, 4);
      sheets.push({ sheet, span });
      // A narrow margin column, then the content.
      sheet.getColumn(1).width = 2;
      sheet.getRow(1).height = 10;
      sheet.getRow(2).height = 30;
      sheet.getRow(3).height = 18;
      sheet.getRow(4).height = 8;
      const last = span + 1;
      if (logoId !== null) {
        // The logo at the far end of the title row.
        // Mirrored with the sheet in Arabic, so it stays opposite the title either way.
        sheet.addImage(logoId, { tl: { col: last - 0.9, row: 0.9 }, ext: { width: 52, height: 45 }, editAs: "oneCell" });
      }
      sheet.mergeCells(2, 2, 2, Math.max(2, last - 1));
      const head = sheet.getCell(2, 2);
      head.value = title;
      base(head, { size: 16, bold: true });
      sheet.mergeCells(3, 2, 3, Math.max(2, last - 1));
      const sub = sheet.getCell(3, 2);
      sub.value = [subtitle, `${words.created} ${created}`].filter(Boolean).join("  ·  ");
      base(sub, { size: 9, color: { argb: MUTED } });
      for (let column = 2; column <= last; column += 1) sheet.getCell(4, column).border = { bottom: { style: "medium", color: { argb: RED } } };
      sheet.pageSetup.printTitlesRow = "1:4";
      return sheet;
    },

    table(sheet, startRow, columns, rows, options = {}) {
      const widths = columns.map((column) => {
        if (column.width) return column.width;
        const type = column.type ?? "text";
        let width = Math.max(12, Array.from(column.label).length + 6, type === "datetime" ? 18 : type === "date" ? 13 : 0);
        for (const row of rows.slice(0, 400)) {
          const value = typedCell(row[column.key], type);
          const shown = value instanceof Date ? "31.12.2026" : typeof value === "number"
            ? new Intl.NumberFormat(LOCALES[lang], { minimumFractionDigits: type === "money" ? 2 : 0, maximumFractionDigits: 2 }).format(value) + (type === "money" ? " €" : "")
            : String(value ?? "");
          width = Math.max(width, ...shown.split(/\r?\n/).map((line) => Array.from(line).length + 3));
        }
        return Math.min(width, 50);
      });
      columns.forEach((_column, index) => {
        const excel = sheet.getColumn(index + 2);
        excel.width = Math.max(excel.width ?? 0, widths[index]!);
      });

      if (!rows.length) {
        columns.forEach((column, index) => {
          const cell = sheet.getCell(startRow, index + 2);
          cell.value = column.label;
          base(cell, { bold: true, color: { argb: "FFFFFFFF" } });
          cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: INK } };
        });
        const empty = sheet.getCell(startRow + 1, 2);
        empty.value = words.empty;
        base(empty, { italic: true, color: { argb: MUTED } });
        return startRow + 3;
      }

      const totals = Boolean(options.totals);
      sheet.addTable({
        name: tableName(options.name ?? sheet.name),
        ref: sheet.getCell(startRow, 2).address,
        headerRow: true,
        totalsRow: totals,
        style: { theme: "TableStyleLight1", showRowStripes: true },
        columns: columns.map((column, index) => ({
          // Table headers must differ from each other.
          name: columns.slice(0, index).some((other) => other.label === column.label) ? `${column.label} ${index + 1}` : column.label,
          filterButton: true,
          ...(totals
            ? column.type === "money"
              ? { totalsRowFunction: "sum" as const }
              : index === 0
                ? { totalsRowLabel: words.total }
                : {}
            : {}),
        })),
        rows: rows.map((row) => columns.map((column) => typedCell(row[column.key], column.type ?? "text"))),
      });

      // Brand the table: an ink header, typed formats, gentle bands, a red rule over the totals.
      const lastRow = startRow + rows.length + (totals ? 1 : 0);
      columns.forEach((column, index) => {
        const type = column.type ?? "text";
        const numeric = type === "money" || type === "number";
        const header = sheet.getCell(startRow, index + 2);
        base(header, { bold: true, color: { argb: "FFFFFFFF" } });
        header.fill = { type: "pattern", pattern: "solid", fgColor: { argb: INK } };
        header.alignment = { vertical: "middle", horizontal: numeric ? "right" : rtl ? "right" : "left", wrapText: true, readingOrder: rtl ? "rtl" : "ltr" };
        for (let line = startRow + 1; line <= startRow + rows.length; line += 1) {
          const cell = sheet.getCell(line, index + 2);
          cell.numFmt = numberFormatOf(type, lang);
          base(cell);
          cell.alignment = {
            vertical: "top",
            horizontal: numeric ? "right" : type === "date" || type === "datetime" ? "center" : rtl ? "right" : "left",
            wrapText: !numeric,
            readingOrder: numeric || type === "date" || type === "datetime" ? "ltr" : rtl ? "rtl" : "ltr",
          };
          cell.border = { bottom: { style: "hair", color: { argb: RULE } } };
          if ((line - startRow) % 2 === 0) cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: PANEL } };
        }
        if (totals) {
          const cell = sheet.getCell(lastRow, index + 2);
          base(cell, { bold: true });
          if (type === "money") cell.numFmt = EURO_FORMAT;
          cell.alignment = { vertical: "middle", horizontal: numeric ? "right" : rtl ? "right" : "left" };
          cell.border = { top: { style: "medium", color: { argb: RED } } };
        }
      });
      sheet.getRow(startRow).height = 24;
      if (totals) sheet.getRow(lastRow).height = 22;
      if (options.freeze !== false) {
        sheet.views = [{ state: "frozen", xSplit: 0, ySplit: startRow, topLeftCell: `A${startRow + 1}`, showGridLines: false, rightToLeft: rtl }];
        sheet.pageSetup.printTitlesRow = `${startRow}:${startRow}`;
      }
      return lastRow + 2;
    },

    facts(sheet, startRow, pairs, span) {
      let row = startRow;
      const valueEnd = Math.max(3, span + 1);
      // The label takes as many columns as it needs for about 18 characters.
      let labelEnd = 2;
      let labelWidth = sheet.getColumn(2).width ?? 10;
      while (labelWidth < 18 && labelEnd < valueEnd - 1) {
        labelEnd += 1;
        labelWidth += sheet.getColumn(labelEnd).width ?? 10;
      }
      for (const [label, value, type] of pairs) {
        if (labelEnd > 2) sheet.mergeCells(row, 2, row, labelEnd);
        const l = sheet.getCell(row, 2);
        l.value = label;
        base(l, { size: 9, color: { argb: MUTED } });
        if (valueEnd > labelEnd + 1) sheet.mergeCells(row, labelEnd + 1, row, valueEnd);
        const v = sheet.getCell(row, labelEnd + 1);
        v.value = value;
        if (type) v.numFmt = numberFormatOf(type, lang);
        base(v, { bold: true });
        v.alignment = { vertical: "middle", horizontal: rtl ? "right" : "left", wrapText: true };
        for (let column = 2; column <= valueEnd; column += 1) sheet.getCell(row, column).fill = { type: "pattern", pattern: "solid", fgColor: { argb: PANEL } };
        row += 1;
      }
      return row + 1;
    },

    heading(sheet, row, text, span) {
      const cell = sheet.getCell(row, 2);
      cell.value = text.toLocaleUpperCase(LOCALES[lang]);
      base(cell, { size: 8.5, bold: true, color: { argb: MUTED } });
      for (let column = 2; column <= span + 1; column += 1) sheet.getCell(row, column).border = { bottom: { style: "thin", color: { argb: RULE } } };
      return row + 1;
    },

    summary(sheet, row, lines, span) {
      let at = row;
      const valueColumn = span + 1;
      const labelColumn = Math.max(2, span);
      for (const line of lines) {
        const label = sheet.getCell(at, labelColumn);
        label.value = line.label;
        base(label, { bold: Boolean(line.strong), size: line.strong ? 11 : 10, color: { argb: line.strong ? INK : MUTED } });
        label.alignment = { horizontal: "right", vertical: "middle" };
        const value = sheet.getCell(at, valueColumn);
        value.value = line.value;
        value.numFmt = EURO_FORMAT;
        base(value, { bold: Boolean(line.strong), size: line.strong ? 11 : 10 });
        value.alignment = { horizontal: "right", vertical: "middle" };
        if (line.strong) {
          for (const cell of [label, value]) cell.border = { top: { style: "medium", color: { argb: RED } } };
          sheet.getRow(at).height = 22;
        }
        at += 1;
      }
      return at + 1;
    },

    note(sheet, row, text, span, options = {}) {
      sheet.mergeCells(row, 2, row, span + 1);
      const cell = sheet.getCell(row, 2);
      cell.value = text;
      base(cell, { size: 9.5, bold: options.bold ?? false, color: { argb: options.colour ?? MUTED } });
      cell.alignment = { wrapText: true, vertical: "top", horizontal: rtl ? "right" : "left" };
      sheet.getRow(row).height = Math.max(18, 14 * Math.ceil(Array.from(text).length / Math.max(40, span * 14)));
      return row + 2;
    },

    async finish(options = {}) {
      if (options.footer === false) return Buffer.from(await book.xlsx.writeBuffer());
      const line = [company.name, company.address, company.phone, company.email, company.vatId ? `USt-IdNr. ${company.vatId}` : ""].filter(Boolean).join("  ·  ");
      for (const { sheet, span } of sheets) {
        const row = sheet.rowCount + 2;
        sheet.mergeCells(row, 2, row, span + 1);
        const cell = sheet.getCell(row, 2);
        cell.value = line;
        base(cell, { size: 8, color: { argb: MUTED } });
        for (let column = 2; column <= span + 1; column += 1) sheet.getCell(row, column).border = { top: { style: "thin", color: { argb: RULE } } };
        sheet.pageSetup.printArea = `A1:${sheet.getColumn(span + 1).letter}${row}`;
      }
      return Buffer.from(await book.xlsx.writeBuffer());
    },
  };
  return kit;
}
