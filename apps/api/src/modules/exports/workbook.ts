import { brandedWorkbook } from "../../lib/excel-kit.js";
import { companyDetails } from "../sales-quotes/sales-quotes.service.js";
import type { ColumnType, Lang, Row } from "./datasets.js";

/**
 * A table export (every list's "Excel" button, the accountant's workbook) on
 * the shared Excel template (lib/excel-kit.ts): letterhead, a real Excel table
 * with filters and a totals row, typed cells, print setup and company footer.
 */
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

const SHEET = { de: "Daten", en: "Data", ar: "البيانات", tr: "Veriler" };

export async function renderTableXlsx(options: WorkbookOptions): Promise<Buffer> {
  const company = await companyDetails();
  const kit = await brandedWorkbook({ lang: options.lang, company, ...(options.creator ? { creator: options.creator } : {}) });
  const sheet = kit.sheet(options.sheetName ?? SHEET[options.lang], {
    title: options.title,
    ...(options.subtitle ? { subtitle: options.subtitle } : {}),
    columns: options.columns.length,
  });
  const next = kit.table(sheet, 6, options.columns, options.rows, { totals: Boolean(options.totals), name: options.sheetName ?? options.title });
  if (options.note) kit.note(sheet, next, options.note, options.columns.length);
  return kit.finish();
}
