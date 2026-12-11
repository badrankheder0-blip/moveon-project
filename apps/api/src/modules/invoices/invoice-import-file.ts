import ExcelJS from "exceljs";

import { AppError } from "../../lib/errors.js";
import { detectOfficeFile } from "../../lib/office-files.js";
import { IMPORT_MAX_ROWS, PAID_HEADERS, REFERENCE_HEADERS } from "./invoice-import.js";

function cellText(cell: ExcelJS.Cell): string {
  if (cell.value instanceof Date) return cell.value.toISOString().slice(0, 10);
  if (cell.type === ExcelJS.ValueType.Formula) {
    throw AppError.unprocessable("Use values, not formulas, in the order and payment-date columns.");
  }
  return cell.text.trim();
}

export async function invoiceImportCsv(bytes: Buffer, name: string): Promise<string> {
  const format = detectOfficeFile(bytes, name, ["csv", "xlsx"]);
  if (!format) throw AppError.unprocessable("Choose an Excel workbook (.xlsx) or CSV table. PDF and older Excel files can be attached to an existing invoice.");
  if (format.extension === "csv") {
    try {
      return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    } catch {
      return new TextDecoder("windows-1252").decode(bytes);
    }
  }
  const book = new ExcelJS.Workbook();
  try {
    await book.xlsx.load(bytes as unknown as ExcelJS.Buffer);
  } catch {
    throw AppError.unprocessable("The Excel workbook could not be read. Save it as an unprotected .xlsx file and try again.");
  }
  const tables: { sheet: ExcelJS.Worksheet; header: number; reference: number; paid: number }[] = [];
  for (const sheet of book.worksheets) {
    for (let line = 1; line <= Math.min(sheet.rowCount, 30); line += 1) {
      let reference = 0;
      let paid = 0;
      sheet.getRow(line).eachCell((cell, column) => {
        const text = cell.text.trim().toLowerCase();
        if (REFERENCE_HEADERS.includes(text)) reference = column;
        if (PAID_HEADERS.includes(text)) paid = column;
      });
      if (reference) {
        tables.push({ sheet, header: line, reference, paid });
        break;
      }
    }
  }
  if (tables.length !== 1) throw AppError.unprocessable("Use one worksheet with an order-number column (Auftrag / Order / رقم الطلب / Sipariş) and an optional payment-date column.");
  const table = tables[0]!;
  const lines: string[][] = Array.from({ length: table.header - 1 }, () => []);
  lines.push(["Auftrag", "Bezahlt am"]);
  let count = 0;
  table.sheet.eachRow((row, line) => {
    if (line <= table.header) return;
    count += 1;
    if (count > IMPORT_MAX_ROWS || line > IMPORT_MAX_ROWS + 30) throw AppError.unprocessable(`At most ${IMPORT_MAX_ROWS} rows per file.`);
    while (lines.length < line - 1) lines.push([]);
    lines.push([cellText(row.getCell(table.reference)), table.paid ? cellText(row.getCell(table.paid)) : ""]);
  });
  return lines.map((row) => row.map((value) => `"${value.replace(/"/g, '""')}"`).join(";")).join("\n");
}
