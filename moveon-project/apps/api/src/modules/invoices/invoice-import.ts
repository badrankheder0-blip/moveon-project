import { db, schema } from "@mon/db";
import { and, asc, inArray, ne } from "drizzle-orm";

import { AppError } from "../../lib/errors.js";
import { businessToday, changeInvoiceStatus, issueInvoice, type ActorContext, type Tx } from "./invoices.service.js";

const { invoices, orders } = schema;

/**
 * Importing invoices from a CSV file.
 *
 * One row per order: the order number ("Auftrag", e.g. UP-2026-000001) and,
 * optionally, the day it was paid ("Bezahlt am", 2026-11-22 or 22.11.2026).
 * A row issues the order's invoice (the normal way: next number, the order's
 * price) and, with a paid day, marks it paid on that day. A row for an order
 * that already has an unpaid invoice and a paid day only marks it paid.
 *
 * Everything is checked before anything happens, and once more inside the
 * transaction that carries it out (the file may have waited for the owner's
 * approval). Any row that does not work stops the whole import: nothing of it
 * is kept, so a file is never half imported.
 */

export const IMPORT_MAX_ROWS = 500;

export interface ImportRow {
  /** The line in the file, for messages ("line 4: …"). */
  line: number;
  reference: string;
  /** "YYYY-MM-DD", or null when the row only issues the invoice. */
  paidAt: string | null;
}

export interface ImportProblem {
  line: number;
  message: string;
}

export interface PlannedRow extends ImportRow {
  orderId: string;
  customer: string;
  amount: string;
  /** "issue": new invoice · "issue_paid": new invoice, paid · "mark_paid": the existing one, paid. */
  action: "issue" | "issue_paid" | "mark_paid";
  invoiceId: string | null;
  invoiceNumber: string | null;
}

export const REFERENCE_HEADERS = ["auftrag", "auftragsnummer", "order", "order number", "reference", "referenz", "الطلب", "رقم الطلب", "sipariş", "sipariş numarası"];
export const PAID_HEADERS = ["bezahlt am", "bezahlt", "paid", "paid on", "paid at", "تاريخ الدفع", "ödeme tarihi"];

/** Splits one CSV line on `;` or `,`, honouring double quotes. */
function splitLine(line: string, delimiter: string): string[] {
  const cells: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i]!;
    if (quoted) {
      if (ch === '"' && line[i + 1] === '"') {
        cell += '"';
        i += 1;
      } else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === delimiter) {
      cells.push(cell);
      cell = "";
    } else cell += ch;
  }
  cells.push(cell);
  return cells.map((value) => value.trim());
}

/** "2026-11-22", "22.11.2026" or "22/11/2026" → "2026-11-22"; null when it is not a real day. */
function dayOf(value: string): string | null {
  let y: number, m: number, d: number;
  const isoMatch = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(value);
  const deMatch = /^(\d{1,2})[./](\d{1,2})[./](\d{4})$/.exec(value);
  if (isoMatch) [y, m, d] = [Number(isoMatch[1]), Number(isoMatch[2]), Number(isoMatch[3])];
  else if (deMatch) [y, m, d] = [Number(deMatch[3]), Number(deMatch[2]), Number(deMatch[1])];
  else return null;
  const date = new Date(Date.UTC(y, m - 1, d));
  if (date.getUTCFullYear() !== y || date.getUTCMonth() !== m - 1 || date.getUTCDate() !== d) return null;
  return date.toISOString().slice(0, 10);
}

/** Reads the file into rows, or says which lines are wrong. */
export function parseInvoiceCsv(text: string): { rows: ImportRow[]; problems: ImportProblem[] } {
  const lines = text.replace(/^\uFEFF/, "").split(/\r?\n/);
  const headerIndex = lines.findIndex((line) => line.trim() !== "" && !/^sep=[;,\t]$/i.test(line.trim()));
  if (headerIndex < 0) return { rows: [], problems: [{ line: 1, message: "The file is empty." }] };

  const headerLine = lines[headerIndex]!;
  const delimiter = [";", ",", "\t"].find((separator) => splitLine(headerLine, separator).some((cell) => REFERENCE_HEADERS.includes(cell.toLowerCase()))) ?? ";";
  const header = splitLine(headerLine, delimiter).map((cell) => cell.toLowerCase());
  const refCol = header.findIndex((cell) => REFERENCE_HEADERS.includes(cell));
  const paidCol = header.findIndex((cell) => PAID_HEADERS.includes(cell));

  if (refCol < 0) {
    return { rows: [], problems: [{ line: headerIndex + 1, message: 'The first line needs a column "Auftrag" (the order number).' }] };
  }

  const rows: ImportRow[] = [];
  const problems: ImportProblem[] = [];
  const seen = new Set<string>();

  for (let i = headerIndex + 1; i < lines.length; i += 1) {
    const raw = lines[i]!;
    if (raw.trim() === "") continue;
    const line = i + 1;
    const cells = splitLine(raw, delimiter);
    const reference = (cells[refCol] ?? "").toUpperCase();
    const paidRaw = paidCol >= 0 ? (cells[paidCol] ?? "") : "";

    if (!/^[A-Z]{2,4}-\d{4}-\d{3,8}$/.test(reference)) {
      problems.push({ line, message: `"${cells[refCol] ?? ""}" is not an order number (e.g. UP-2026-000001).` });
      continue;
    }
    if (seen.has(reference)) {
      problems.push({ line, message: `Order ${reference} appears twice in the file.` });
      continue;
    }
    seen.add(reference);

    let paidAt: string | null = null;
    if (paidRaw) {
      paidAt = dayOf(paidRaw);
      if (!paidAt) {
        problems.push({ line, message: `"${paidRaw}" is not a date (use 2026-11-22 or 22.11.2026).` });
        continue;
      }
      if (paidAt > businessToday()) {
        problems.push({ line, message: `The paid date ${paidRaw} is in the future.` });
        continue;
      }
    }

    rows.push({ line, reference, paidAt });
  }

  if (rows.length === 0 && problems.length === 0) problems.push({ line: headerIndex + 2, message: "The file has no rows." });
  if (rows.length > IMPORT_MAX_ROWS) problems.push({ line: 0, message: `At most ${IMPORT_MAX_ROWS} rows per file.` });

  return { rows, problems };
}

/** Which orders invoice and how: works out what each row will do, or why it can't. */
export async function planInvoiceImport(rows: readonly ImportRow[], executor: Tx | typeof db = db): Promise<{ plan: PlannedRow[]; problems: ImportProblem[] }> {
  const references = rows.map((row) => row.reference);
  const found = references.length
    ? await executor
        .select({ id: orders.id, reference: orders.reference, status: orders.status, totalGross: orders.totalGross, contactName: orders.contactName })
        .from(orders)
        .where(inArray(orders.reference, references))
    : [];
  const byReference = new Map(found.map((order) => [order.reference, order]));
  const live = found.length
    ? await executor
        .select({ id: invoices.id, number: invoices.number, orderId: invoices.orderId, status: invoices.status, totalGross: invoices.totalGross })
        .from(invoices)
        .where(and(inArray(invoices.orderId, found.map((order) => order.id)), ne(invoices.status, "cancelled")))
    : [];
  const invoiceByOrder = new Map(live.map((invoice) => [invoice.orderId, invoice]));

  const plan: PlannedRow[] = [];
  const problems: ImportProblem[] = [];

  for (const row of rows) {
    const order = byReference.get(row.reference);
    if (!order) {
      problems.push({ line: row.line, message: `Order ${row.reference} does not exist.` });
      continue;
    }

    const invoice = invoiceByOrder.get(order.id);
    if (invoice) {
      if (!row.paidAt) {
        problems.push({ line: row.line, message: `Order ${row.reference} already has invoice ${invoice.number}.` });
      } else if (invoice.status === "paid") {
        problems.push({ line: row.line, message: `Invoice ${invoice.number} of order ${row.reference} is already paid.` });
      } else {
        plan.push({ ...row, orderId: order.id, customer: order.contactName, amount: invoice.totalGross, action: "mark_paid", invoiceId: invoice.id, invoiceNumber: invoice.number });
      }
      continue;
    }

    if (order.status !== "confirmed" && order.status !== "completed") {
      problems.push({ line: row.line, message: `Order ${row.reference} is not confirmed, so it cannot be invoiced.` });
      continue;
    }
    if (!(Number(order.totalGross) > 0)) {
      problems.push({ line: row.line, message: `Order ${row.reference} has no price yet.` });
      continue;
    }

    plan.push({
      ...row,
      orderId: order.id,
      customer: order.contactName,
      amount: order.totalGross,
      action: row.paidAt ? "issue_paid" : "issue",
      invoiceId: null,
      invoiceNumber: null,
    });
  }

  return { plan, problems };
}

export type ImportApprovalRow = Pick<PlannedRow, "reference" | "orderId" | "invoiceId" | "amount" | "action" | "paidAt">;

export function importApprovalRows(plan: readonly PlannedRow[]): ImportApprovalRow[] {
  return plan.map(({ reference, orderId, invoiceId, amount, action, paidAt }) => ({ reference, orderId, invoiceId, amount, action, paidAt }));
}

/**
 * Carries an import out inside the caller's transaction. Plans again first;
 * the first problem stops everything (the caller's transaction rolls back).
 */
export async function runInvoiceImport(tx: Tx, rows: readonly ImportRow[], userId: string, context: ActorContext, expected?: readonly ImportApprovalRow[]) {
  if (expected?.length) {
    await tx.select({ id: orders.id }).from(orders).where(inArray(orders.id, expected.map((row) => row.orderId))).orderBy(asc(orders.id)).for("update");
  }
  const { plan, problems } = await planInvoiceImport(rows, tx);
  if (problems.length > 0) {
    throw AppError.unprocessable(`Line ${problems[0]!.line}: ${problems[0]!.message}`, { problems });
  }

  if (expected) {
    const approved = new Map(expected.map((row) => [row.reference, row]));
    const changed = importApprovalRows(plan).some((row) => {
      const previous = approved.get(row.reference);
      return !previous || previous.orderId !== row.orderId || previous.invoiceId !== row.invoiceId ||
        previous.amount !== row.amount || previous.action !== row.action || previous.paidAt !== row.paidAt;
    });
    if (expected.length !== plan.length || changed) {
      throw AppError.unprocessable("The import changed after it was requested. Review the file and ask for a new approval.");
    }
  }

  const done: { reference: string; invoiceNumber: string; action: PlannedRow["action"] }[] = [];
  for (const row of plan) {
    let invoiceId = row.invoiceId;
    let invoiceNumber = row.invoiceNumber;
    if (row.action !== "mark_paid") {
      const invoice = await issueInvoice(row.orderId, userId, context, tx);
      invoiceId = invoice.id;
      invoiceNumber = invoice.number;
    }
    if (row.paidAt && invoiceId) {
      // Midday UTC: the same calendar day in Germany, whatever the season.
      await changeInvoiceStatus(tx, invoiceId, { paid: true }, userId, context, new Date(`${row.paidAt}T12:00:00Z`));
    }
    done.push({ reference: row.reference, invoiceNumber: invoiceNumber ?? "", action: row.action });
  }

  return { done };
}

/** Rows that are safe to store in an approval request: only what the import needs. */
export function storedRows(rows: readonly ImportRow[]): ImportRow[] {
  return rows.map((row) => ({ line: row.line, reference: row.reference, paidAt: row.paidAt }));
}
