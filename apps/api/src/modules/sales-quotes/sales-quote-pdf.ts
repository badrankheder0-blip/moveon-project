import { dayDe, euroDe, startPdf } from "../../lib/pdf.js";
import { drawPdfBrandHeader, loadPdfBrandLogo, pdfBrand, pdfTextFeatures, pdfTextFont, registerPdfBrandFonts } from "../../lib/pdf-brand.js";

/**
 * The PDF of a quote the office writes by hand (Quotes & visits), attached to
 * the email that sends it. Same letterhead, fonts and footer as the quote a
 * booking gets automatically (orders/order-quote.ts), with the price table a
 * hand-written quote has: every line with its quantity, unit price and amount.
 */
export interface SalesQuotePdfInput {
  number: string;
  issuedAt: Date;
  validUntil: string | null;
  customer: { name: string; company: string | null; address: string | null };
  lines: { description: string; qty: number; unitNet: number; group: string | null }[];
  vatRate: number;
  totals: { net: number; vatAmount: number; gross: number };
  company: { name: string; address?: string | null; email?: string | null; phone?: string | null };
}

export async function renderSalesQuotePdf(input: SalesQuotePdfInput): Promise<{ filename: string; data: Buffer }> {
  const logo = await loadPdfBrandLogo();
  const { doc, done } = startPdf({
    margins: { top: 42, right: 50, bottom: 96, left: 50 },
    info: { Title: `Angebot ${input.number}`, Author: input.company.name, CreationDate: input.issuedAt },
  });
  registerPdfBrandFonts(doc);
  const left = doc.page.margins.left;
  const right = doc.page.width - doc.page.margins.right;
  const width = right - left;
  const { ink, muted, red, border } = pdfBrand;
  const issued = new Intl.DateTimeFormat("de-DE", { dateStyle: "medium", timeZone: "Europe/Berlin" }).format(input.issuedAt);

  drawPdfBrandHeader(doc, { logo, companyName: input.company.name, title: "Angebot", subtitle: `${input.number} · ${issued}` });

  // Who it is for, and how long it holds.
  const gutter = 24;
  const colWidth = (width - gutter) / 2;
  const blocks: [string, string][] = [
    ["Angebot für", [input.customer.company, input.customer.name, input.customer.address].filter(Boolean).join("\n")],
    ["Gültig bis", input.validUntil ? dayDe(input.validUntil) : ""],
  ];
  const top = doc.y;
  let end = top;
  for (const [j, [label, value]] of blocks.entries()) {
    if (!value) continue;
    const x = left + j * (colWidth + gutter);
    doc.font("B").fontSize(8.5).fillColor(muted).text(label, x, top, { width: colWidth });
    doc.font(pdfTextFont(value)).fontSize(11).fillColor(ink).text(value, x, top + 14, { width: colWidth, ...pdfTextFeatures(value) });
    end = Math.max(end, doc.y);
  }
  doc.y = end + 25;

  // The price table: description · quantity · unit price · amount, all net.
  const cols = { qty: 52, unit: 86, amount: 90 };
  const descWidth = width - cols.qty - cols.unit - cols.amount - 18;
  const xQty = left + descWidth + 6;
  const xUnit = xQty + cols.qty + 6;
  const xAmount = xUnit + cols.unit + 6;
  const bottom = () => doc.page.height - doc.page.margins.bottom;

  const tableHeader = () => {
    doc.font("Heading").fontSize(17).fillColor(ink).text("Leistungen", left, doc.y, { width });
    const y = doc.y + 8;
    doc.font("B").fontSize(8.5).fillColor(muted);
    doc.text("Beschreibung", left, y, { width: descWidth });
    doc.text("Menge", xQty, y, { width: cols.qty, align: "right" });
    doc.text("Einzelpreis netto", xUnit, y, { width: cols.unit, align: "right" });
    doc.text("Betrag netto", xAmount, y, { width: cols.amount, align: "right" });
    doc.moveTo(left, y + 15).lineTo(right, y + 15).lineWidth(0.6).strokeColor(border).stroke();
    doc.y = y + 22;
  };
  const qtyText = (qty: number) => qty.toLocaleString("de-DE", { maximumFractionDigits: 2 });

  tableHeader();
  let group: string | null = null;
  for (const line of input.lines) {
    const font = pdfTextFont(line.description);
    const options = { width: descWidth, ...pdfTextFeatures(line.description) };
    const height = doc.font(font).fontSize(10.5).heightOfString(line.description, options);
    const groupHeight = line.group && line.group !== group ? 20 : 0;
    if (doc.y + groupHeight + height + 10 > bottom()) {
      doc.addPage();
      tableHeader();
    }
    if (line.group && line.group !== group) {
      doc.font(pdfTextFont(line.group, true)).fontSize(9.5).fillColor(red).text(line.group, left, doc.y + 2, { width, ...pdfTextFeatures(line.group) });
      doc.y += 5;
    }
    group = line.group;
    const y = doc.y;
    doc.font(font).fontSize(10.5).fillColor(ink).text(line.description, left, y, options);
    doc.font("R").fontSize(10.5).fillColor(ink);
    doc.text(qtyText(line.qty), xQty, y, { width: cols.qty, align: "right" });
    doc.text(euroDe(line.unitNet), xUnit, y, { width: cols.unit, align: "right" });
    doc.text(euroDe(Math.round(line.qty * line.unitNet * 100) / 100), xAmount, y, { width: cols.amount, align: "right" });
    doc.moveTo(left, y + height + 5).lineTo(right, y + height + 5).lineWidth(0.4).strokeColor(border).stroke();
    doc.y = y + height + 11;
  }

  // Net, VAT, and the total the customer pays.
  const summaryHeight = 86;
  if (doc.y + 10 + summaryHeight > bottom()) doc.addPage();
  const summaryTop = doc.y + 10;
  const labelX = right - 250;
  const sum = (label: string, value: string, y: number, strong = false) => {
    doc.font(strong ? "B" : "R").fontSize(strong ? 12 : 10).fillColor(strong ? ink : muted).text(label, labelX, y, { width: 140 });
    doc.font(strong ? "Heading" : "R").fontSize(strong ? 16 : 10).fillColor(strong ? red : ink).text(value, right - 110, strong ? y - 3 : y, { width: 110, align: "right" });
  };
  sum("Nettobetrag", euroDe(input.totals.net), summaryTop);
  sum(`MwSt. (${input.vatRate.toLocaleString("de-DE")} %)`, euroDe(input.totals.vatAmount), summaryTop + 18);
  doc.moveTo(labelX, summaryTop + 40).lineTo(right, summaryTop + 40).lineWidth(0.7).strokeColor(ink).stroke();
  sum("Gesamtbetrag", euroDe(input.totals.gross), summaryTop + 52, true);

  const pages = doc.bufferedPageRange();
  for (let page = pages.start; page < pages.start + pages.count; page += 1) {
    doc.switchToPage(page);
    doc.page.margins.bottom = 0;
    const y = doc.page.height - 69;
    doc.moveTo(left, y).lineTo(right, y).lineWidth(0.5).strokeColor(border).stroke();
    doc.font(pdfTextFont(input.company.name, true)).fontSize(8).fillColor(ink)
      .text(input.company.name, left, y + 8, { width: width - 110, height: 12, ...pdfTextFeatures(input.company.name) });
    const contact = [input.company.address, input.company.email, input.company.phone].filter(Boolean).join(" · ");
    doc.font(pdfTextFont(contact)).fontSize(8).fillColor(muted)
      .text(contact, left, y + 20, { width: width - 110, height: 32, ...pdfTextFeatures(contact) });
    doc.font("R").text(`Seite ${page - pages.start + 1} / ${pages.count}`, right - 100, y + 8, { width: 100, align: "right" });
  }
  doc.end();
  return { filename: `Angebot-${input.number}.pdf`, data: await done };
}
