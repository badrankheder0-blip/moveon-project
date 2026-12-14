/**
 * Every file the dashboard hands out comes from one of two templates:
 * - Excel (lib/excel-kit.ts): the logo and title on top, a real Excel table
 *   (header with filters, banded rows, a totals row that sums), typed cells,
 *   print setup;
 * - PDF (lib/pdf-kit.ts): the letterhead, drawn by the server for lists,
 *   orders, quotes, invoices and damage reports alike.
 * The import template is an Excel file the import reads back.
 */
import ExcelJS from "exceljs";

import { API, book, call, check, login, register, results } from "./lib.mjs";

console.log("Excel and PDF files share one template");

const owner = await login(process.env.OWNER_EMAIL ?? "owner@moveongo.test", process.env.OWNER_PASSWORD ?? "OwnerPass123!");
const stamp = Date.now();
const email = `files-${stamp}@test.de`;
const customer = await register(email);
const { order } = await book(customer, email);

const raw = async (path) => {
  const res = await fetch(API + path, { headers: { Authorization: `Bearer ${owner}`, Origin: "http://localhost:3200" } });
  return { status: res.status, type: res.headers.get("content-type") ?? "", bytes: Buffer.from(await res.arrayBuffer()) };
};
const workbook = async (bytes) => {
  const book = new ExcelJS.Workbook();
  await book.xlsx.load(bytes);
  return book;
};
const isPdf = (bytes) => bytes.subarray(0, 5).toString("latin1") === "%PDF-";

// ── A list as Excel ───────────────────────────────────────────────────────────
const filters = JSON.stringify({ search: email });
const excel = await call("GET", `/api/exports/orders?format=excel&lang=de&title=Auftr%C3%A4ge&filters=${encodeURIComponent(filters)}`, { token: owner });
check("the orders list exports as Excel", excel.status === 200 && typeof excel.json?.xlsx === "string", `HTTP ${excel.status}`);
if (excel.json?.xlsx) {
  const book = await workbook(Buffer.from(excel.json.xlsx, "base64"));
  const sheet = book.worksheets[0];
  const tables = sheet.getTables?.() ?? [];
  check("the rows are a real Excel table", tables.length === 1);
  check("the title stands above the table", sheet.getCell("B2").value === "Aufträge");
  check("the logo is on the sheet", sheet.getImages().length === 1);
  check("the table header is the columns' names", sheet.getRow(6).getCell(2).value === "Auftrag");
  const totalCol = excel.json.columns.findIndex((c) => c.key === "total") + 2;
  const amount = sheet.getRow(7).getCell(totalCol);
  check("money stays a number in euros", typeof amount.value === "number" && String(amount.numFmt).includes("€"), `${amount.value} ${amount.numFmt}`);
  check("the header stays in view when scrolling", sheet.views?.[0]?.state === "frozen" && sheet.views[0].ySplit === 6);
}

// ── The invoices list sums its money columns ─────────────────────────────────
const invoiceList = await call("GET", "/api/exports/invoices?format=excel&lang=de&filters=%7B%7D", { token: owner });
if (invoiceList.json?.xlsx) {
  const book = await workbook(Buffer.from(invoiceList.json.xlsx, "base64"));
  const table = book.worksheets[0].getTables()[0];
  const model = table?.table ?? table;
  check("the invoices table has a totals row", Boolean(model?.totalsRow));
} else {
  check("the invoices list exports as Excel", false, `HTTP ${invoiceList.status}`);
}

// ── A list as PDF ─────────────────────────────────────────────────────────────
const pdfList = await call("GET", `/api/exports/orders?format=pdf&lang=ar&filters=${encodeURIComponent(filters)}`, { token: owner });
check("the list's PDF is drawn by the server", pdfList.status === 200 && typeof pdfList.json?.pdf === "string" && isPdf(Buffer.from(pdfList.json.pdf, "base64")), `HTTP ${pdfList.status}`);
check("the PDF answer still carries the rows", Array.isArray(pdfList.json?.rows) && pdfList.json.rows.length === 1);

// ── Documents open as PDFs on the letterhead ─────────────────────────────────
const orderPdf = await raw(`/api/exports/documents/order/${order.json.id}`);
check("the order opens as a PDF", orderPdf.status === 200 && orderPdf.type.includes("application/pdf") && isPdf(orderPdf.bytes), `HTTP ${orderPdf.status} ${orderPdf.type}`);

const quote = await call("POST", "/api/sales-quotes", { token: owner, body: { customerType: "private", customerName: "Datei Test", customerEmail: email, lines: [{ description: "Malerarbeiten", qty: 2, unitNet: 150 }] } });
if (quote.json?.quote?.id ?? quote.json?.id) {
  const id = quote.json.quote?.id ?? quote.json.id;
  const quotePdf = await raw(`/api/exports/documents/quote/${id}`);
  check("a written quote opens as a PDF", quotePdf.status === 200 && isPdf(quotePdf.bytes), `HTTP ${quotePdf.status}`);
  await call("DELETE", `/api/sales-quotes/${id}`, { token: owner });
} else {
  check("a written quote can be made", false, `HTTP ${quote.status} ${quote.text.slice(0, 120)}`);
}

const invoices = await call("GET", "/api/invoices", { token: owner });
const invoice = invoices.json?.invoices?.[0];
if (invoice) {
  const invoicePdf = await raw(`/api/exports/documents/invoice/${invoice.id}`);
  check("an invoice opens as a PDF", invoicePdf.status === 200 && isPdf(invoicePdf.bytes), `HTTP ${invoicePdf.status}`);
  const invoiceXlsx = await raw(`/api/invoices/${invoice.id}/export?format=xlsx`);
  const book = invoiceXlsx.status === 200 ? await workbook(invoiceXlsx.bytes) : null;
  const sheet = book?.worksheets[0];
  check("the invoice's Excel file lists its positions as a table", (sheet?.getTables() ?? []).length === 1, `HTTP ${invoiceXlsx.status}`);
  check("the invoice's Excel file carries the logo", (sheet?.getImages() ?? []).length === 1);
} else {
  check("there is an invoice to open", false);
}

// ── The customer downloads their own invoice ─────────────────────────────────
{
  await call("PATCH", `/api/orders/${order.json.id}/status`, { token: owner, body: { status: "completed" } });
  await call("PATCH", "/api/users/me", { token: customer, body: { profileAddress: { street: "Bebelstraße", houseNumber: "64", zip: "46049", city: "Oberhausen" } } });
  const issued = (await call("POST", "/api/invoices", { token: owner, body: { orderId: order.json.id } })).json?.invoice;
  const asCustomer = async (token, id) => {
    const res = await fetch(`${API}/api/invoices/mine/${id}/pdf`, { headers: { Authorization: `Bearer ${token}`, Origin: "http://localhost:3200" } });
    return { status: res.status, bytes: Buffer.from(await res.arrayBuffer()) };
  };
  const draft = await asCustomer(customer, issued?.id);
  check("A draft invoice is not the customer's to download yet", draft.status === 404, `HTTP ${draft.status}`);
  await call("POST", `/api/invoices/${issued?.id}/send`, { token: owner, body: { attachPdf: true } });
  const mine = await asCustomer(customer, issued?.id);
  check("The customer downloads their sent invoice as a PDF", mine.status === 200 && isPdf(mine.bytes), `HTTP ${mine.status}`);
  const stranger = await register(`files-other-${stamp}@test.de`);
  const theirs = await asCustomer(stranger, issued?.id);
  check("Another customer cannot download it", theirs.status === 404, `HTTP ${theirs.status}`);
}

// ── The import template reads back ───────────────────────────────────────────
const template = await raw("/api/invoices/import-template?lang=de");
check("the import template is an Excel file", template.status === 200 && template.type.includes("spreadsheetml"), `HTTP ${template.status}`);
const form = new FormData();
form.append("file", new Blob([template.bytes]), "vorlage.xlsx");
form.append("preview", "true");
const read = await fetch(API + "/api/invoices/import", { method: "POST", headers: { Authorization: `Bearer ${owner}`, Origin: "http://localhost:3200" }, body: form });
const answer = await read.json().catch(() => null);
const problems = answer?.error?.details?.problems ?? [];
// The sample orders may or may not exist here: either way the file is read as a table of two rows.
check(
  "the import reads the template's table back",
  read.status === 200 || (read.status === 422 && problems.length > 0 && problems.every((p) => p.line >= 7)),
  `HTTP ${read.status} ${JSON.stringify(problems.slice(0, 2))}`,
);

const failed = results.filter((r) => !r.ok).length;
console.log(`\n${results.length - failed}/${results.length} passed`);
process.exit(failed ? 1 : 0);
