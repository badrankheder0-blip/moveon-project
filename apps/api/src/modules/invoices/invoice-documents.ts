import { existsSync } from "node:fs";

import ExcelJS from "exceljs";
import PDFDocument from "pdfkit";

import type { CustomerSnapshot, InvoiceRow } from "./invoices.service.js";

const FONT_DIRS = ["/usr/share/fonts/dejavu", "/usr/share/fonts/truetype/dejavu", "/usr/share/fonts/TTF"];

function fontFiles(): { regular: string; bold: string } | null {
  for (const dir of FONT_DIRS) {
    const regular = `${dir}/DejaVuSans.ttf`;
    const bold = `${dir}/DejaVuSans-Bold.ttf`;
    if (existsSync(regular) && existsSync(bold)) return { regular, bold };
  }
  return null;
}

const euroDe = (value: number | string) =>
  `${(Number(value) || 0).toLocaleString("de-DE", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €`;

const dayDe = (iso: string | null | undefined) => {
  if (!iso) return "";
  const [y, m, d] = iso.slice(0, 10).split("-");
  return `${d}.${m}.${y}`;
};

const instantDe = (value: Date | null) =>
  value ? value.toLocaleDateString("de-DE", { timeZone: "Europe/Berlin", day: "2-digit", month: "2-digit", year: "numeric" }) : "";

const addressLines = (address: string | undefined) => (address ? address.split(/,\s*/).filter(Boolean) : []);

const qtyDe = (qty: number) => qty.toLocaleString("de-DE", { maximumFractionDigits: 3 });

export interface InvoiceDocumentInput {
  invoice: InvoiceRow;
  orderReference: string | null;
}

function facts({ invoice, orderReference }: InvoiceDocumentInput) {
  const customer = invoice.customer as CustomerSnapshot;
  const seller = invoice.seller;
  const details = invoice.details ?? {};
  const rate = Number(invoice.vatRate);
  const rateText = `${rate.toLocaleString("de-DE", { maximumFractionDigits: 2 })} %`;
  const dates = customer.serviceDates ?? [];
  const sellerName = seller.name || "m.on";
  const reference = orderReference ?? customer.reference ?? "";
  const detailed = invoice.lines.some((line) => typeof line.qty === "number" && typeof line.unitNet === "number");
  const meta: [string, string][] = [
    ["Rechnungsnr.", invoice.number],
    ["Rechnungsdatum", dayDe(invoice.issueDate)],
    ["Leistungsdatum", dates.length ? dates.map(dayDe).join(" – ") : "entspricht Rechnungsdatum"],
    ...(reference ? ([["Auftrag", reference]] as [string, string][]) : []),
    ["Fällig am", dayDe(invoice.dueDate)],
  ];
  const service: [string, string][] = [
    ...(details.services?.length ? ([["Leistungen", details.services.join(", ")]] as [string, string][]) : []),
    ...(details.fromAddress ? ([[details.toAddress ? "Von" : "Leistungsort", details.fromAddress]] as [string, string][]) : []),
    ...(details.toAddress ? ([["Nach", details.toAddress]] as [string, string][]) : []),
  ];
  return { customer, seller, details, rate, rateText, sellerName, detailed, meta, service };
}

export function renderInvoicePdf(input: InvoiceDocumentInput): Promise<Buffer> {
  const { invoice } = input;
  const { customer, seller, details, rateText, sellerName, detailed, meta, service } = facts(input);
  const doc = new PDFDocument({ size: "A4", margin: 50, bufferPages: true, info: { Title: `Rechnung ${invoice.number}`, Author: sellerName } });
  const fonts = fontFiles();
  if (fonts) {
    doc.registerFont("R", fonts.regular);
    doc.registerFont("B", fonts.bold);
  } else {
    doc.registerFont("R", "Helvetica");
    doc.registerFont("B", "Helvetica-Bold");
  }

  const chunks: Buffer[] = [];
  doc.on("data", (chunk: Buffer) => chunks.push(chunk));
  const done = new Promise<Buffer>((resolve, reject) => {
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);
  });

  const left = 50;
  const right = doc.page.width - 50;
  const width = right - left;
  const ink = "#252b28";
  const muted = "#737870";
  const red = "#d71635";
  const bottom = () => doc.page.height - 130;
  const ensure = (space: number) => {
    if (doc.y + space > bottom()) {
      doc.addPage();
      doc.y = 50;
    }
  };

  doc.font("B").fontSize(20).fillColor(red).text(sellerName, left, 50, { width: width / 2 });
  doc.font("B").fontSize(22).fillColor(ink).text("Rechnung", left, 48, { width, align: "right" });
  doc.font("R").fontSize(10).fillColor(muted).text(invoice.number, left, doc.y, { width, align: "right" });
  if (invoice.status === "cancelled") doc.font("B").fontSize(11).fillColor(red).text("STORNIERT", left, doc.y + 2, { width, align: "right" });
  const ruleY = Math.max(doc.y + 8, 98);
  doc.moveTo(left, ruleY).lineTo(right, ruleY).lineWidth(2).strokeColor(red).stroke();

  const blockTop = ruleY + 22;
  doc.font("R").fontSize(7.5).fillColor(muted).text([sellerName, seller.address].filter(Boolean).join(" · "), left, blockTop, { width: 270, underline: true });
  doc.moveDown(0.6);
  doc.font("B").fontSize(11).fillColor(ink).text(customer.company || customer.name, { width: 270 });
  doc.font("R").fontSize(10.5).fillColor(ink);
  if (customer.company) doc.text(customer.name, { width: 270 });
  for (const line of addressLines(customer.address)) doc.text(line, { width: 270 });
  if (customer.vatId) doc.font("R").fontSize(9).fillColor(muted).text(`USt-IdNr. ${customer.vatId}`, { width: 270 });
  const leftEnd = doc.y;

  let metaY = blockTop;
  for (const [label, value] of meta) {
    doc.font("R").fontSize(9.5).fillColor(muted).text(label, 340, metaY, { width: 95 });
    doc.font(label === "Fällig am" ? "B" : "R").fontSize(9.5).fillColor(ink).text(value, 435, metaY, { width: right - 435 });
    metaY = Math.max(doc.y, metaY + 14) + 2;
  }
  doc.y = Math.max(leftEnd, metaY) + 20;

  if (service.length || details.description) {
    ensure(60);
    const top = doc.y;
    doc.font("B").fontSize(10).fillColor(ink).text("Leistungsbeschreibung", left + 12, top + 10, { width: width - 24 });
    doc.moveDown(0.3);
    for (const [label, value] of service) {
      const rowY = doc.y;
      doc.font("R").fontSize(9.5).fillColor(muted).text(label, left + 12, rowY, { width: 90 });
      doc.font("R").fontSize(9.5).fillColor(ink).text(value, left + 104, rowY, { width: width - 116 });
      doc.y = Math.max(doc.y, rowY + 13) + 1;
    }
    if (details.description) {
      doc.moveDown(0.3);
      doc.font("R").fontSize(9.5).fillColor(ink).text(details.description, left + 12, doc.y, { width: width - 24 });
    }
    const end = doc.y + 10;
    doc.save().roundedRect(left, top, width, end - top, 6).lineWidth(0.8).strokeColor("#e3e5de").stroke().restore();
    doc.y = end + 16;
  }

  const cols = detailed
    ? [
        { key: "pos", x: left, w: 28, align: "left" as const, title: "Pos." },
        { key: "label", x: left + 30, w: 225, align: "left" as const, title: "Leistung" },
        { key: "qty", x: left + 258, w: 70, align: "right" as const, title: "Menge" },
        { key: "unit", x: left + 330, w: 85, align: "right" as const, title: "Einzelpreis netto" },
        { key: "amount", x: left + 417, w: width - 417, align: "right" as const, title: "Betrag brutto" },
      ]
    : [
        { key: "label", x: left, w: width - 130, align: "left" as const, title: "Leistung" },
        { key: "amount", x: right - 120, w: 120, align: "right" as const, title: "Betrag (brutto)" },
      ];

  const head = () => {
    const y = doc.y;
    doc.font("B").fontSize(8.5).fillColor(muted);
    for (const col of cols) doc.text(col.title, col.x, y, { width: col.w, align: col.align });
    doc.y = y + 14;
    doc.moveTo(left, doc.y).lineTo(right, doc.y).lineWidth(0.8).strokeColor(ink).stroke();
    doc.y += 6;
  };
  ensure(40);
  head();

  invoice.lines.forEach((line, index) => {
    if (doc.y + 30 > bottom()) {
      doc.addPage();
      doc.y = 50;
      head();
    }
    const y = doc.y;
    let end = y;
    for (const col of cols) {
      doc.fillColor(ink);
      if (col.key === "pos") doc.font("R").fontSize(9.5).text(String(index + 1), col.x, y, { width: col.w });
      if (col.key === "label") {
        doc.font("R").fontSize(9.5).text(line.label, col.x, y, { width: col.w });
        if (line.detail) doc.font("R").fontSize(8.5).fillColor(muted).text(line.detail, col.x, doc.y, { width: col.w });
      }
      if (col.key === "qty" && typeof line.qty === "number") doc.font("R").fontSize(9.5).text(`${qtyDe(line.qty)}${line.unit ? ` ${line.unit}` : ""}`, col.x, y, { width: col.w, align: "right" });
      if (col.key === "unit" && typeof line.unitNet === "number") doc.font("R").fontSize(9.5).text(euroDe(line.unitNet), col.x, y, { width: col.w, align: "right" });
      if (col.key === "amount") doc.font("R").fontSize(9.5).text(line.amount < 0 ? `−${euroDe(Math.abs(line.amount))}` : euroDe(line.amount), col.x, y, { width: col.w, align: "right" });
      end = Math.max(end, doc.y);
    }
    doc.y = end + 5;
    doc.moveTo(left, doc.y).lineTo(right, doc.y).lineWidth(0.5).strokeColor("#e3e5de").stroke();
    doc.y += 6;
  });

  ensure(70);
  const sums: [string, string, boolean][] = [
    ["Nettobetrag", euroDe(invoice.netAmount), false],
    [`Umsatzsteuer ${rateText}`, euroDe(invoice.vatAmount), false],
    ["Rechnungsbetrag", euroDe(invoice.totalGross), true],
  ];
  for (const [label, value, strong] of sums) {
    const y = doc.y;
    doc.font(strong ? "B" : "R").fontSize(strong ? 12 : 10).fillColor(ink).text(label, right - 260, y, { width: 150 });
    doc.text(value, right - 110, y, { width: 110, align: "right" });
    doc.y = y + (strong ? 20 : 15);
  }

  if (details.notes) {
    ensure(40);
    doc.moveDown(0.5);
    doc.font("B").fontSize(9.5).fillColor(ink).text("Bemerkungen", left, doc.y, { width });
    doc.font("R").fontSize(9.5).fillColor(ink).text(details.notes, left, doc.y, { width });
  }

  ensure(90);
  doc.moveDown(0.8);
  doc.font("R").fontSize(10).fillColor(ink);
  if (invoice.status === "cancelled") {
    doc.text("Diese Rechnung wurde storniert und ist nicht zu bezahlen.", left, doc.y, { width });
  } else if (invoice.paidAt) {
    doc.text(`Betrag dankend erhalten am ${instantDe(invoice.paidAt)}.`, left, doc.y, { width });
  } else {
    doc.text(`Bitte überweisen Sie den Rechnungsbetrag bis zum ${dayDe(invoice.dueDate)} unter Angabe der Rechnungsnummer ${invoice.number}${seller.iban ? " auf das folgende Konto:" : "."}`, left, doc.y, { width });
    if (seller.iban) {
      doc.moveDown(0.4);
      const bank: [string, string][] = [
        ["Kontoinhaber", sellerName],
        ["IBAN", seller.iban],
        ...(seller.bic ? ([["BIC", seller.bic]] as [string, string][]) : []),
        ...(seller.bank ? ([["Bank", seller.bank]] as [string, string][]) : []),
        ["Verwendungszweck", invoice.number],
      ];
      for (const [label, value] of bank) {
        const y = doc.y;
        doc.font("R").fontSize(9.5).fillColor(muted).text(label, left, y, { width: 110 });
        doc.font("R").fontSize(9.5).fillColor(ink).text(value, left + 112, y, { width: width - 112 });
        doc.y = Math.max(doc.y, y + 13);
      }
    }
  }
  doc.moveDown(0.8);
  doc.font("R").fontSize(10).fillColor(ink).text("Vielen Dank für Ihren Auftrag.", left, doc.y, { width });

  const footer = [
    [sellerName, ...addressLines(seller.address), seller.managingDirector ? `Geschäftsführung: ${seller.managingDirector}` : ""],
    [seller.email ?? "", seller.phone ?? "", seller.website ?? ""],
    [seller.iban ? `IBAN ${seller.iban}` : "", seller.bic ? `BIC ${seller.bic}` : "", seller.vatId ? `USt-IdNr. ${seller.vatId}` : "", seller.taxNumber ? `St.-Nr. ${seller.taxNumber}` : "", seller.register ?? ""],
  ].map((col) => col.filter(Boolean).join("\n"));
  const range = doc.bufferedPageRange();
  for (let page = range.start; page < range.start + range.count; page += 1) {
    doc.switchToPage(page);
    doc.page.margins.bottom = 0;
    const top = doc.page.height - 100;
    doc.moveTo(left, top).lineTo(right, top).lineWidth(0.6).strokeColor("#e3e5de").stroke();
    const colWidth = (width - 24) / 3;
    footer.forEach((text, i) => {
      doc.font("R").fontSize(7.5).fillColor("#4a514d").text(text, left + i * (colWidth + 12), top + 8, { width: colWidth, lineBreak: true, height: 60 });
    });
    if (range.count > 1) doc.font("R").fontSize(7.5).fillColor(muted).text(`Seite ${page + 1} von ${range.count}`, left, doc.page.height - 30, { width, align: "right" });
  }

  doc.end();
  return done;
}

export async function renderInvoiceXlsx(input: InvoiceDocumentInput): Promise<Buffer> {
  const { invoice } = input;
  const { customer, details, rateText, sellerName, meta, service } = facts(input);
  const book = new ExcelJS.Workbook();
  book.creator = sellerName;
  book.created = new Date();
  const sheet = book.addWorksheet("Rechnung", { views: [{ showGridLines: false }], pageSetup: { paperSize: 9, orientation: "portrait", fitToPage: true, fitToWidth: 1, fitToHeight: 0 } });
  sheet.columns = [{ width: 18 }, { width: 46 }, { width: 30 }, { width: 10 }, { width: 10 }, { width: 18 }, { width: 18 }];
  const euroFormat = '#,##0.00 "€";-#,##0.00 "€"';

  const title = sheet.addRow([`Rechnung ${invoice.number}`]);
  title.font = { bold: true, size: 16, color: { argb: "FFD71635" } };
  sheet.addRow([sellerName]).font = { color: { argb: "FF737870" } };
  if (invoice.status === "cancelled") sheet.addRow(["STORNIERT"]).font = { bold: true, color: { argb: "FFD71635" } };
  sheet.addRow([]);

  for (const [label, value] of meta) {
    sheet.addRow([label, value]).getCell(1).font = { color: { argb: "FF737870" } };
  }
  sheet.addRow([]);
  sheet.addRow(["Kunde"]).font = { bold: true };
  const who: [string, string | undefined][] = [
    ["Firma", customer.company],
    ["Name", customer.name],
    ["Adresse", customer.address],
    ["E-Mail", customer.email],
    ["Telefon", customer.phone],
    ["USt-IdNr.", customer.vatId],
  ];
  for (const [label, value] of who) if (value) sheet.addRow([label, value]).getCell(1).font = { color: { argb: "FF737870" } };

  if (service.length || details.description) {
    sheet.addRow([]);
    sheet.addRow(["Leistungsbeschreibung"]).font = { bold: true };
    for (const [label, value] of service) sheet.addRow([label, value]).getCell(1).font = { color: { argb: "FF737870" } };
    if (details.description) sheet.addRow(["", details.description]).getCell(2).alignment = { wrapText: true, vertical: "top" };
  }

  sheet.addRow([]);
  const header = sheet.addRow(["Pos.", "Leistung", "Details", "Menge", "Einheit", "Einzelpreis netto", "Betrag brutto"]);
  header.eachCell((cell) => {
    cell.font = { bold: true, color: { argb: "FFFFFFFF" } };
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF252B28" } };
    cell.alignment = { vertical: "middle" };
  });
  invoice.lines.forEach((line, index) => {
    const row = sheet.addRow([index + 1, line.label, line.detail ?? "", line.qty ?? null, line.unit ?? "", line.unitNet ?? null, line.amount]);
    row.getCell(6).numFmt = euroFormat;
    row.getCell(7).numFmt = euroFormat;
    row.getCell(2).alignment = { wrapText: true, vertical: "top" };
    row.eachCell((cell) => {
      cell.border = { bottom: { style: "thin", color: { argb: "FFE3E5DE" } } };
    });
  });
  sheet.addRow([]);
  const totals: [string, number, boolean][] = [
    ["Nettobetrag", Number(invoice.netAmount), false],
    [`Umsatzsteuer ${rateText}`, Number(invoice.vatAmount), false],
    ["Rechnungsbetrag", Number(invoice.totalGross), true],
  ];
  for (const [label, value, strong] of totals) {
    const row = sheet.addRow(["", "", "", "", "", label, value]);
    row.getCell(7).numFmt = euroFormat;
    if (strong) row.font = { bold: true };
  }
  if (details.notes) {
    sheet.addRow([]);
    sheet.addRow(["Bemerkungen"]).font = { bold: true };
    sheet.addRow(["", details.notes]).getCell(2).alignment = { wrapText: true, vertical: "top" };
  }

  const data = await book.xlsx.writeBuffer();
  return Buffer.from(data);
}
