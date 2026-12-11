import ExcelJS from "exceljs";

import type { ColumnType, Lang, Row } from "./datasets.js";

export interface WorkbookColumn {
  key: string;
  label: string;
  type?: ColumnType;
}

export interface WorkbookOptions {
  title: string;
  sheetName?: string;
  subtitle?: string;
  note?: string;
  creator?: string;
  lang: Lang;
  columns: WorkbookColumn[];
  rows: Row[];
  totals?: boolean;
}

const WORDS = {
  de: { sheet: "Daten", total: "Gesamt", empty: "Keine Einträge im gewählten Zeitraum." },
  en: { sheet: "Data", total: "Total", empty: "No entries in the selected period." },
  ar: { sheet: "البيانات", total: "المجموع", empty: "لا توجد سجلات في الفترة المختارة." },
  tr: { sheet: "Veriler", total: "Toplam", empty: "Seçilen dönemde kayıt yok." },
};

const LOCALES = { de: "de-DE", en: "en-GB", ar: "ar-DE", tr: "tr-TR" };
const DATE_FORMATS = { de: 'dd"."mm"."yyyy', en: "dd/mm/yyyy", ar: "dd/mm/yyyy", tr: 'dd"."mm"."yyyy' };
const EURO_FORMAT = '#,##0.00 "€";[Red]-#,##0.00 "€"';

function typedValue(value: Row[string] | undefined, type: ColumnType): ExcelJS.CellValue {
  if (value === null || value === undefined || value === "") return null;
  if (type === "money" || type === "number") {
    const number = Number(value);
    return Number.isFinite(number) ? number : String(value);
  }
  if (type === "date" || type === "datetime") {
    const date = new Date(type === "date" ? `${value}T00:00:00Z` : String(value));
    return Number.isNaN(date.getTime()) ? String(value) : date;
  }
  return String(value);
}

export async function renderTableXlsx(options: WorkbookOptions): Promise<Buffer> {
  const words = WORDS[options.lang];
  const rtl = options.lang === "ar";
  const book = new ExcelJS.Workbook();
  book.creator = options.creator ?? "m.on";
  book.created = new Date();
  book.calcProperties.fullCalcOnLoad = true;
  const sheet = book.addWorksheet((options.sheetName ?? words.sheet).replace(/[\\/*?:[\]]/g, " ").slice(0, 31), {
    views: [{ state: "frozen", xSplit: 2, ySplit: 5, topLeftCell: "C6", rightToLeft: rtl, showGridLines: false }],
    pageSetup: { paperSize: 9, orientation: "landscape", fitToPage: true, fitToWidth: 1, fitToHeight: 0, printTitlesRow: "1:5", margins: { left: 0.25, right: 0.25, top: 0.25, bottom: 0.25, header: 0, footer: 0 } },
  });
  sheet.getColumn(1).width = 2;
  const lastColumn = options.columns.length + 1;
  const widths = options.columns.map((column) => {
    const type = column.type ?? "text";
    let width = Math.max(18, Array.from(column.label).length + 5, type === "datetime" ? 23 : 0);
    for (const row of options.rows) {
      const value = typedValue(row[column.key], type);
      const displayed = value instanceof Date ? (type === "datetime" ? "31.12.2026 23:59" : "31.12.2026")
        : typeof value === "number" ? new Intl.NumberFormat(LOCALES[options.lang], { minimumFractionDigits: type === "money" ? 2 : 0, maximumFractionDigits: 2 }).format(value) + (type === "money" ? " €" : "")
        : String(value ?? "");
      width = Math.max(width, ...displayed.split(/\r?\n/).map((line) => Array.from(line).length + 4));
    }
    return Math.min(width, 48);
  });
  options.columns.forEach((column, index) => {
    const excelColumn = sheet.getColumn(index + 2);
    excelColumn.width = widths[index]!;
    excelColumn.numFmt = column.type === "money" ? EURO_FORMAT
      : column.type === "number" ? "#,##0.##"
      : column.type === "date" ? DATE_FORMATS[options.lang]
      : column.type === "datetime" ? `${DATE_FORMATS[options.lang]} hh:mm` : "@";
  });
  sheet.mergeCells(2, 2, 2, lastColumn);
  sheet.mergeCells(3, 2, 3, lastColumn);
  sheet.getCell(2, 2).value = options.title;
  sheet.getCell(2, 2).font = { name: "Arial", size: 14, bold: true, color: { argb: "FF252B28" } };
  sheet.getRow(2).height = 24;
  for (let column = 2; column <= lastColumn; column += 1) {
    sheet.getCell(2, column).border = { bottom: { style: "thin", color: { argb: "FFD71635" } } };
  }
  sheet.getCell(3, 2).value = options.subtitle ?? sheet.name;
  options.columns.forEach((column, index) => {
    const cell = sheet.getCell(5, index + 2);
    cell.value = column.label;
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFF2F2F2" } };
    cell.font = { name: "Arial", size: 10, bold: true, color: { argb: "FF252B28" } };
    cell.alignment = { horizontal: "center", vertical: "middle", wrapText: true, readingOrder: rtl ? "rtl" : "ltr" };
  });
  sheet.getRow(5).height = Math.max(20, ...options.columns.map((column, index) => 15 * Math.ceil((Array.from(column.label).length + 2) / (widths[index]! - 3))));
  options.rows.forEach((record, index) => {
    const row = sheet.getRow(index + 6);
    let lines = 1;
    options.columns.forEach((column, columnIndex) => {
      const cell = row.getCell(columnIndex + 2);
      const value = typedValue(record[column.key], column.type ?? "text");
      cell.value = value;
      const numeric = column.type === "number" || column.type === "money";
      cell.alignment = { horizontal: numeric ? "right" : value instanceof Date ? "center" : rtl ? "right" : "left", indent: value instanceof Date ? 0 : 1, vertical: "middle", wrapText: !numeric, readingOrder: numeric || value instanceof Date ? "ltr" : rtl ? "rtl" : "ltr" };
      if (typeof value === "string") lines = Math.max(lines, value.split(/\r?\n/).reduce((count, line) => count + Math.max(1, Math.ceil(Array.from(line).length / (widths[columnIndex]! - 4))), 0));
      if (index % 2 === 1) cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFFAFAF7" } };
    });
    row.height = Math.max(22, lines * 15);
  });
  const lastDataRow = options.rows.length + 5;
  sheet.autoFilter = { from: { row: 5, column: 2 }, to: { row: Math.max(5, lastDataRow), column: lastColumn } };
  let footerRow = lastDataRow + 2;
  if (!options.rows.length) sheet.getCell(6, 2).value = words.empty;
  if (options.totals && options.rows.length) {
    sheet.getCell(footerRow, 2).value = words.total;
    options.columns.forEach((column, index) => {
      const cell = sheet.getCell(footerRow, index + 2);
      cell.border = { top: { style: "thin", color: { argb: "FFD71635" } } };
      cell.font = { name: "Arial", size: 10, bold: true };
      if (column.type === "money") {
        const letter = sheet.getColumn(index + 2).letter;
        const cents = options.rows.reduce((total, row) => total + Math.round(Number(row[column.key] ?? 0) * 100), 0);
        cell.value = { formula: `SUM(${letter}6:${letter}${lastDataRow})`, result: cents / 100 };
        cell.numFmt = EURO_FORMAT;
        cell.alignment = { horizontal: "right", indent: 1, vertical: "middle", readingOrder: "ltr" };
      }
    });
    footerRow += 2;
  }
  if (options.note) {
    sheet.mergeCells(footerRow, 2, footerRow, lastColumn);
    sheet.getCell(footerRow, 2).value = options.note;
    sheet.getCell(footerRow, 2).alignment = { wrapText: true };
    sheet.getRow(footerRow).height = 30;
  }
  sheet.eachRow((row) => row.eachCell((cell) => {
    if (!cell.font?.name) cell.font = { name: "Arial", size: 10, color: { argb: "FF252B28" }, ...cell.font };
    cell.alignment = { vertical: "middle", horizontal: rtl ? "right" : "left", readingOrder: rtl ? "rtl" : "ltr", ...cell.alignment };
  }));
  sheet.pageSetup.printArea = `B2:${sheet.getColumn(lastColumn).letter}${sheet.rowCount}`;
  return Buffer.from(await book.xlsx.writeBuffer());
}
