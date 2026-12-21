import type { Locale } from "@mon/core";
import QRCode from "qrcode";

import { euroDe, startPdf } from "./pdf.js";
import { loadPdfBrandLogo, pdfTextFeatures, pdfTextFont, pdfVisualText, registerPdfBrandFonts } from "./pdf-brand.js";

/**
 * One letterhead for every document a customer receives: booking overview,
 * quote, invoice, cancellation invoice. Laid out after DIN 5008 (form B), the
 * way German business letters are read: the sender's line and the recipient
 * where a window envelope shows them, the document's facts in a block on the
 * right, the title, the positions, the totals, how to pay, and the legal
 * details (register, tax numbers, bank) in the footer of every page.
 */

export interface KitCompany {
  name: string;
  legalForm?: string | null;
  address?: string | null;
  email?: string | null;
  phone?: string | null;
  website?: string | null;
  register?: string | null;
  vatId?: string | null;
  taxNumber?: string | null;
  managingDirector?: string | null;
  iban?: string | null;
  bic?: string | null;
  bank?: string | null;
}

export const kitColors = {
  ink: "#1d2220",
  body: "#2d3330",
  muted: "#6b716d",
  faint: "#9aa09b",
  red: "#d71635",
  redSoft: "#fdf1f3",
  rule: "#e4e6e0",
  panel: "#f6f7f4",
};

const LEFT = 56;
const RIGHT_MARGIN = 50;
const FOOTER_HEIGHT = 66;
const TOP = 38;

type Doc = PDFKit.PDFDocument;

export interface Column {
  title: string;
  width: number;
  align?: "left" | "right";
}

export interface TableRow {
  cells: string[];
  /** A second, smaller line under the first cell. */
  detail?: string;
  /** A heading row spanning the table (e.g. one service of several). */
  group?: string;
  strong?: boolean;
}

export interface KitDocument {
  doc: Doc;
  left: number;
  right: number;
  width: number;
  /** Starts a new page when less than `space` points remain above the footer. */
  ensure(space: number): void;
  letterhead(): void;
  addressBlock(input: { recipient: string[]; meta: [string, string][]; wrapMetaValues?: boolean }): void;
  title(text: string, badge?: string): void;
  paragraph(text: string, options?: { muted?: boolean; size?: number; gap?: number }): void;
  /** Labelled facts in columns; `weights` sets their relative widths. */
  facts(pairs: [string, string][], columns?: number, weights?: number[]): void;
  table(columns: Column[], rows: TableRow[]): void;
  totals(rows: { label: string; value: string; strong?: boolean; accent?: boolean; hint?: string }[]): void;
  payment(input: PaymentInput): Promise<void>;
  callout(title: string, text: string): void;
  /** A section heading: a short red bar, the title, a hairline under it. */
  section(title: string): void;
  /** Label / value lines, the label in a narrow column on the left. */
  rows(pairs: [string, string][], options?: { labelWidth?: number }): void;
  /**
   * A data table for lists (exports): columns share the width by weight,
   * banded rows, the header repeats on every page, an optional totals row.
   */
  grid(columns: GridColumn[], rows: string[][], options?: { totals?: string[] }): void;
  /** Two signature lines, e.g. "Ort, Datum" and "Unterschrift". */
  signatures(leftLabel: string, rightLabel: string): void;
  /** "Bei Fragen …", then the greeting and the sender, as a letter closes. */
  closing(question: string, sender: string): void;
  end(): Promise<Buffer>;
}

export interface GridColumn {
  title: string;
  /** Relative width; when no column has one, widths are measured from the content. */
  weight?: number;
  /** Numbers and dates: never wrapped. */
  nowrap?: boolean;
  align?: "left" | "right" | "center";
}

export interface PaymentInput {
  title: string;
  intro: string;
  amount: number;
  reference: string;
  /** Lines shown when no IBAN is set (e.g. paid online). */
  fallback?: string;
}

const splitAddress = (address: string | null | undefined) => (address ? address.split(/,\s*|\n/).map((part) => part.trim()).filter(Boolean) : []);

/** A German IBAN in groups of four, as printed on every bank statement. */
const groupedIban = (iban: string) => iban.replace(/\s+/g, "").replace(/(.{4})/g, "$1 ").trim();

/**
 * EPC069-12 ("GiroCode"): scanned by any German banking app, it fills in the
 * transfer — recipient, IBAN, amount and reference — so nothing is mistyped.
 */
export async function giroCode(input: { name: string; iban: string; bic?: string | null | undefined; amount: number; reference: string }): Promise<Buffer | null> {
  if (!(input.amount > 0) || input.amount > 999_999_999.99) return null;
  const payload = [
    "BCD", "002", "1", "SCT",
    (input.bic ?? "").replace(/\s+/g, ""),
    input.name.slice(0, 70),
    input.iban.replace(/\s+/g, ""),
    `EUR${input.amount.toFixed(2)}`,
    "", "",
    input.reference.slice(0, 140),
  ].join("\n");
  try {
    return await QRCode.toBuffer(payload, { errorCorrectionLevel: "M", margin: 0, scale: 8, color: { dark: "#1d2220", light: "#ffffff" } });
  } catch {
    return null;
  }
}

const letterheadLabels = {
  de: {
    phone: "Tel.", bank: "Bankverbindung", director: "Geschäftsführung:", vat: "USt-IdNr.", tax: "Steuernr.",
    page: (p: number, n: number) => `Seite ${p} von ${n}`,
  },
  en: {
    phone: "Phone:", bank: "Bank details", director: "Managing director:", vat: "VAT ID:", tax: "Tax number:",
    page: (p: number, n: number) => `Page ${p} of ${n}`,
  },
  ar: {
    phone: "هاتف:", bank: "بيانات الحساب البنكي", director: "المدير المسؤول:", vat: "رقم ضريبة القيمة المضافة:", tax: "الرقم الضريبي:",
    page: (p: number, n: number) => `صفحة ${p} من ${n}`,
  },
  tr: {
    phone: "Telefon:", bank: "Banka bilgileri", director: "Genel müdür:", vat: "KDV numarası:", tax: "Vergi numarası:",
    page: (p: number, n: number) => `Sayfa ${p} / ${n}`,
  },
};

export async function createKitDocument(input: {
  title: string;
  /** The number shown on later pages' running header, e.g. "RE-2026-0012". */
  number: string;
  company: KitCompany;
  issuedAt?: Date;
  /** Wide tables (list exports) print on landscape A4. */
  landscape?: boolean;
  /** Localize the letterhead and footer when requested by the planner. */
  locale?: Locale;
  /** Explicit page labels take precedence, e.g. for list exports. */
  pageLabel?: (page: number, of: number) => string;
}): Promise<KitDocument> {
  const labels = letterheadLabels[input.locale ?? "de"];
  const rtl = input.locale === "ar";
  const pageLabel = input.pageLabel ?? labels.page;
  const logo = await loadPdfBrandLogo();
  const { doc, done } = startPdf({
    ...(input.landscape ? { layout: "landscape" as const } : {}),
    margins: { top: TOP, right: RIGHT_MARGIN, bottom: FOOTER_HEIGHT + 18, left: LEFT },
    info: { Title: `${input.title} ${input.number}`.trim(), Author: input.company.name, ...(input.issuedAt ? { CreationDate: input.issuedAt } : {}) },
  });
  registerPdfBrandFonts(doc);
  const { ink, body, muted, faint, red, rule, panel } = kitColors;
  const left = LEFT;
  const right = doc.page.width - RIGHT_MARGIN;
  const width = right - left;
  const company = input.company;
  const companyName = [company.name, company.legalForm].filter(Boolean).join(" ");
  const phone = company.phone ? `${labels.phone} ${company.phone}` : "";
  const limit = () => doc.page.height - FOOTER_HEIGHT - 12;

  const text = (value: string, x: number, y: number | undefined, options: PDFKit.Mixins.TextOptions & { bold?: boolean | undefined; size?: number; color?: string; heading?: boolean }) => {
    const { bold, size = 9.5, color = body, heading, ...rest } = options;
    // The heading face has no Arabic letters: Arabic titles use the bold Arabic face.
    const arabic = pdfTextFont(value) !== "R";
    doc.font(heading ? (arabic ? "ArabicBold" : "Heading") : pdfTextFont(value, bold)).fontSize(size).fillColor(color);
    const shown = pdfVisualText(value);
    return y === undefined ? doc.text(shown, { ...rest, ...pdfTextFeatures(value) }) : doc.text(shown, x, y, { ...rest, ...pdfTextFeatures(value) });
  };

  /** Later pages carry a slim running header instead of the full letterhead. */
  const runningHeader = () => {
    const y = TOP - 6;
    if (logo) doc.image(logo, left, y - 4, { fit: [54, 24], valign: "center" });
    else text(company.name, left, y, { bold: true, size: 11, color: red });
    text(`${input.title} ${input.number}`.trim(), left, y + 3, { width, align: "right", size: 8.5, color: muted });
    doc.moveTo(left, y + 26).lineTo(right, y + 26).lineWidth(0.5).strokeColor(rule).stroke();
    doc.y = y + 44;
  };

  doc.on("pageAdded", runningHeader);

  const ensure = (space: number) => {
    if (doc.y + space > limit()) doc.addPage();
  };

  const kit: KitDocument = {
    doc,
    left,
    right,
    width,
    ensure,

    letterhead() {
      // A slim brand bar across the very top edge.
      doc.rect(0, 0, doc.page.width, 5).fill(red);
      const y = TOP;
      if (logo) doc.image(logo, left, y, { fit: [104, 46] });
      else text(company.name, left, y + 8, { bold: true, size: 18, color: red, width: 220 });

      const contact = [phone, company.email ?? ""].filter(Boolean);
      const block = [
        ...splitAddress(company.address),
        ...(rtl ? contact : [contact.join("  ·  ")]),
        company.website ?? "",
      ].filter(Boolean);
      text(companyName, left + 230, y + 2, { width: width - 230, align: "right", bold: true, size: 9.5, color: ink });
      for (const line of block) text(line, left + 230, undefined, { width: width - 230, align: "right", size: 8.5, color: muted, lineGap: 1 });
      doc.y = Math.max(doc.y, y + 50) + 6;
    },

    addressBlock({ recipient, meta, wrapMetaValues = false }) {
      const top = Math.max(doc.y + 8, 112);
      const leftWidth = 250;
      // The sender's return line, small and underlined above the recipient.
      const sender = [companyName, ...splitAddress(company.address)].join(" · ");
      const align = rtl ? "right" : "left";
      text(sender, left, top, { width: leftWidth, align, size: 6.5, color: faint, underline: true, height: 10, lineBreak: false, ellipsis: true });
      let y = top + 16;
      recipient.forEach((line, index) => {
        text(line, left, y, { width: leftWidth, align, size: index === 0 ? 11 : 10, bold: index === 0, color: ink });
        y = doc.y + 1.5;
      });
      const leftEnd = y;

      // The document's facts, right column, in a soft panel.
      const metaX = left + 292;
      const metaWidth = right - metaX;
      // The label column is as wide as its longest label, so the values get
      // the rest: at a fixed 92 pt only 87 pt were left, too little for
      // "UP-2026-000300" in bold, which broke onto the date below it.
      doc.font(rtl ? "Arabic" : "R").fontSize(8);
      const labelWidth = Math.min(96, Math.ceil(Math.max(40, ...meta.map(([label]) => doc.widthOfString(pdfVisualText(label))))) + 10);
      const valueWidth = metaWidth - 24 - labelWidth;
      const labelX = rtl ? right - 12 - labelWidth : metaX + 12;
      const valueX = metaX + 12 + (rtl ? 0 : labelWidth);
      // The first row (the document's number) stays on one line, made a
      // little smaller if it must; later rows (a service period) may wrap.
      const firstSize = (() => {
        const value = meta[0]?.[1] ?? "";
        let size = 9;
        doc.font(pdfTextFont(value, true));
        while (size > 7 && doc.fontSize(size).widthOfString(pdfVisualText(value)) > valueWidth) size -= 0.5;
        return size;
      })();
      const rowHeights = meta.map(([, value], index) => {
        if (!wrapMetaValues || index === 0) return 17;
        doc.font(pdfTextFont(value, false)).fontSize(9);
        const height = doc.heightOfString(pdfVisualText(value), { width: valueWidth, ...pdfTextFeatures(value) });
        return Math.max(17, Math.ceil(height) + 5);
      });
      const panelHeight = rowHeights.reduce((total, height) => total + height, 16);
      doc.roundedRect(metaX, top - 4, metaWidth, panelHeight, 5).fill(panel);
      let rowY = top + 6;
      meta.forEach(([label, value], index) => {
        text(label, labelX, rowY, { width: labelWidth, align, size: 8, color: muted, lineBreak: false });
        const wrap = wrapMetaValues && index > 0;
        text(value, valueX, rowY - 0.5, { width: valueWidth, size: index === 0 ? firstSize : 9, color: ink, bold: index === 0, align: rtl ? "left" : "right", lineBreak: wrap, ellipsis: !wrap });
        rowY += rowHeights[index] ?? 17;
      });
      doc.y = Math.max(leftEnd, top - 4 + panelHeight) + 24;
    },

    title(value, badge) {
      ensure(60);
      const y = doc.y;
      text(value, left, y, { heading: true, size: 21, color: ink, width: width - (badge ? 130 : 0) });
      const end = doc.y;
      if (badge) {
        doc.font("B").fontSize(7.5);
        const badgeWidth = doc.widthOfString(badge) + 18;
        doc.roundedRect(right - badgeWidth, y + 5, badgeWidth, 18, 9).fill(kitColors.redSoft);
        text(badge, right - badgeWidth, y + 10.5, { width: badgeWidth, align: "center", bold: true, size: 7.5, color: red, characterSpacing: 0.6 });
      }
      doc.moveTo(left, end + 5).lineTo(left + 36, end + 5).lineWidth(2).strokeColor(red).stroke();
      doc.y = end + 15;
    },

    paragraph(value, options = {}) {
      ensure(30);
      text(value, left, doc.y, { width, size: options.size ?? 10, color: options.muted ? muted : body, lineGap: 2 });
      doc.y += options.gap ?? 8;
    },

    facts(pairs, columns = 2, weights) {
      const shown = pairs.filter(([, value]) => value);
      if (!shown.length) return;
      const gutter = 20;
      const parts = weights && weights.length === columns ? weights : Array.from({ length: columns }, () => 1);
      const total = parts.reduce((sum, part) => sum + part, 0);
      const widths = parts.map((part) => ((width - gutter * (columns - 1)) * part) / total);
      for (let i = 0; i < shown.length; i += columns) {
        ensure(40);
        const rowTop = doc.y;
        let rowEnd = rowTop;
        shown.slice(i, i + columns).forEach(([label, value], j) => {
          const colWidth = widths[j]!;
          const x = left + widths.slice(0, j).reduce((sum, w) => sum + w + gutter, 0);
          text(label.toUpperCase(), x, rowTop, { width: colWidth, size: 7, bold: true, color: faint, characterSpacing: 0.6 });
          text(value, x, rowTop + 11, { width: colWidth, size: 10, color: ink, lineGap: 1 });
          rowEnd = Math.max(rowEnd, doc.y);
        });
        doc.y = rowEnd + 12;
      }
      doc.y += 4;
    },

    table(columns, rows) {
      // The first column takes what the others leave; those sit flush with
      // the right edge, a gutter apart.
      const gap = 12;
      const fixed = columns.slice(1).reduce((sum, column) => sum + column.width + gap, 0);
      const widths = [width - fixed, ...columns.slice(1).map((column) => column.width)];
      const xs: number[] = [left];
      let cursor = right;
      for (let i = columns.length - 1; i >= 1; i -= 1) {
        cursor -= widths[i]!;
        xs[i] = cursor;
        cursor -= gap;
      }

      const header = () => {
        const y = doc.y;
        doc.rect(left, y, width, 22).fill(ink);
        columns.forEach((column, i) => {
          text(column.title.toUpperCase(), xs[i]! + (i === 0 ? 10 : 0), y + 7.5, {
            width: widths[i]! - (i === 0 ? 10 : 0) - (i === columns.length - 1 ? 10 : 0),
            align: column.align ?? "left",
            bold: true, size: 7, color: "#ffffff", characterSpacing: 0.6, lineBreak: false,
          });
        });
        doc.y = y + 22;
      };

      ensure(60);
      header();
      for (const row of rows) {
        if (row.group) {
          if (doc.y + 44 > limit()) { doc.addPage(); header(); }
          const y = doc.y + 8;
          text(row.group, left + 10, y, { width: width - 20, bold: true, size: 9.5, color: red });
          doc.y = doc.y + 2;
          continue;
        }
        doc.font(pdfTextFont(row.cells[0] ?? "")).fontSize(9.5);
        const firstWidth = widths[0]! - 10;
        const mainHeight = doc.heightOfString(row.cells[0] ?? "", { width: firstWidth, ...pdfTextFeatures(row.cells[0] ?? "") });
        doc.fontSize(8);
        const detailHeight = row.detail ? doc.heightOfString(row.detail, { width: firstWidth }) + 2 : 0;
        const height = mainHeight + detailHeight + 11;
        if (doc.y + height > limit()) { doc.addPage(); header(); }
        const y = doc.y + 5.5;
        columns.forEach((column, i) => {
          const value = row.cells[i] ?? "";
          text(value, xs[i]! + (i === 0 ? 10 : 0), y, {
            width: widths[i]! - (i === 0 ? 10 : 0) - (i === columns.length - 1 ? 10 : 0),
            align: column.align ?? "left", size: 9.5, bold: row.strong, color: ink,
          });
        });
        if (row.detail) text(row.detail, xs[0]! + 10, y + mainHeight + 2, { width: firstWidth, size: 8, color: muted });
        doc.y = y + mainHeight + detailHeight + 5.5;
        doc.moveTo(left, doc.y).lineTo(right, doc.y).lineWidth(0.5).strokeColor(rule).stroke();
      }
      doc.y += 14;
    },

    totals(rows) {
      const blockWidth = 262;
      const x = right - blockWidth;
      const strongRows = rows.filter((row) => row.strong).length;
      ensure(rows.length * 20 + strongRows * 16 + 10);
      for (const row of rows) {
        const y = doc.y;
        if (row.strong) {
          const height = row.hint ? 36 : 29;
          doc.roundedRect(x, y, blockWidth, height, 5).fill(row.accent ? red : ink);
          text(row.label, x + 12, y + (row.hint ? 7 : 9), { width: 140, bold: true, size: 10, color: "#ffffff" });
          if (row.hint) text(row.hint, x + 12, y + 20.5, { width: 150, size: 7.5, color: row.accent ? "#ffe3e8" : "#c9cdc8" });
          text(row.value, x + 120, y + (row.hint ? 8.5 : 6.5), { width: blockWidth - 132, align: "right", heading: true, size: 15, color: "#ffffff" });
          doc.y = y + height + 5;
        } else {
          text(row.label, x + 12, y, { width: 160, size: 9.5, color: muted });
          text(row.value, x + 120, y, { width: blockWidth - 132, align: "right", size: 9.5, color: ink });
          doc.y = y + 16;
        }
      }
      doc.y += 8;
    },

    async payment(pay) {
      const iban = company.iban?.trim();
      const qr = iban ? await giroCode({ name: companyName, iban, bic: company.bic, amount: pay.amount, reference: pay.reference }) : null;
      const rows: [string, string][] = iban
        ? [
            ["Empfänger", companyName],
            ["IBAN", groupedIban(iban)],
            ...(company.bic || company.bank ? ([["BIC / Bank", [company.bic, company.bank].filter(Boolean).join(" · ")]] as [string, string][]) : []),
            ["Betrag", euroDe(pay.amount)],
            ["Verwendungszweck", pay.reference],
          ]
        : [];
      const qrSize = 78;
      const innerWidth = width - 32 - (qr ? qrSize + 24 : 0);
      doc.font("R").fontSize(9.5);
      const introHeight = pay.intro ? doc.heightOfString(pay.intro, { width: innerWidth, lineGap: 2 }) + 3 : -4;
      const fallbackHeight = !iban && pay.fallback ? doc.heightOfString(pay.fallback, { width: innerWidth }) + 6 : 0;
      const height = Math.max(30 + introHeight + rows.length * 14 + fallbackHeight + 12, qr ? qrSize + 40 : 0);
      ensure(height + 10);
      const top = doc.y;
      doc.roundedRect(left, top, width, height, 6).fill(panel);
      doc.rect(left, top, 3, height).fill(red);
      text(pay.title, left + 16, top + 14, { width: innerWidth, bold: true, size: 10.5, color: ink });
      if (pay.intro) text(pay.intro, left + 16, doc.y + 3, { width: innerWidth, size: 9.5, color: body, lineGap: 2 });
      let y = doc.y + 8;
      for (const [label, value] of rows) {
        text(label, left + 16, y, { width: 104, size: 8.5, color: muted, lineBreak: false });
        text(value, left + 122, y - 0.5, { width: innerWidth - 106, size: 9.5, color: ink, bold: label === "Verwendungszweck" || label === "Betrag", lineBreak: false, ellipsis: true });
        y += 14;
      }
      if (!iban && pay.fallback) text(pay.fallback, left + 16, y, { width: innerWidth, size: 9.5, color: body });
      if (qr) {
        const qrX = right - 16 - qrSize;
        doc.roundedRect(qrX - 6, top + 12, qrSize + 12, qrSize + 12, 4).fill("#ffffff");
        doc.image(qr, qrX, top + 18, { width: qrSize, height: qrSize });
        text("GiroCode · mit der Banking-App scannen", qrX - 14, top + qrSize + 28, { width: qrSize + 28, align: "center", size: 6.5, color: muted });
      }
      doc.y = top + height + 13;
    },

    callout(title, value) {
      doc.font("R").fontSize(9.5);
      const height = doc.heightOfString(value, { width: width - 32, lineGap: 1.5 }) + 34;
      ensure(height + 8);
      const top = doc.y;
      doc.roundedRect(left, top, width, height, 6).fill(kitColors.redSoft);
      text(title, left + 16, top + 10, { width: width - 32, bold: true, size: 9.5, color: red });
      text(value, left + 16, doc.y + 2, { width: width - 32, size: 9.5, color: body, lineGap: 1.5 });
      doc.y = top + height + 12;
    },

    section(title) {
      ensure(56);
      doc.y += 6;
      const y = doc.y;
      doc.rect(left, y + 1, 3, 12).fill(red);
      text(title, left + 11, y, { width: width - 11, bold: true, size: 11.5, color: ink });
      const end = Math.max(doc.y, y + 14) + 4;
      doc.moveTo(left, end).lineTo(right, end).lineWidth(0.5).strokeColor(rule).stroke();
      doc.y = end + 9;
    },

    rows(pairs, options = {}) {
      const labelWidth = options.labelWidth ?? 150;
      const valueX = left + labelWidth + 14;
      const valueWidth = right - valueX;
      for (const [label, raw] of pairs) {
        const value = raw.trim() || "—";
        doc.font(pdfTextFont(value)).fontSize(9.5);
        const height = Math.max(doc.heightOfString(value, { width: valueWidth, lineGap: 1, ...pdfTextFeatures(value) }), 12);
        ensure(height + 8);
        const y = doc.y;
        text(label, left, y + 0.5, { width: labelWidth, size: 8.5, color: muted });
        text(value, valueX, y, { width: valueWidth, size: 9.5, color: value === "—" ? faint : ink, lineGap: 1 });
        doc.y = Math.max(doc.y, y + 12) + 5;
      }
      doc.y += 4;
    },

    grid(columns, rows, options = {}) {
      const pad = 6;
      let size = columns.length > 9 ? 7.6 : columns.length > 6 ? 8.2 : 8.8;
      let headSize = 6.8;
      const measure1 = (value: string, bold: boolean, fontSize: number) => {
        doc.font(pdfTextFont(value, bold)).fontSize(fontSize);
        return doc.widthOfString(pdfVisualText(value), pdfTextFeatures(value));
      };
      let widths: number[];
      if (columns.some((column) => column.weight !== undefined)) {
        const total = columns.reduce((sum, column) => sum + (column.weight ?? 1), 0);
        widths = columns.map((column) => (width * (column.weight ?? 1)) / total);
      } else {
        // Measured: a column is never narrower than its longest header word or
        // the longest word in it (so nothing breaks inside a word), numbers and
        // dates never wrap, text gets what most of its rows need. When even
        // that is wider than the page, the type gets a little smaller.
        const sample = rows.slice(0, 300);
        const plan = () => {
          const wants = columns.map((column, i) => {
            const headerWord = Math.max(...column.title.toUpperCase().split(/\s+/).map((word) => measure1(word, true, headSize) + word.length * 0.4));
            const values = sample.map((row) => row[i] ?? "").filter(Boolean);
            const lengths = values.map((value) => measure1(value, false, size)).sort((a, b) => a - b);
            const longest = lengths.at(-1) ?? 0;
            if (column.nowrap) {
              const min = Math.max(headerWord, longest) + pad * 2 + 1;
              return { min, want: min, rigid: true };
            }
            const longestWord = Math.max(0, ...values.slice(0, 150).flatMap((value) => value.split(/\s+/).map((word) => measure1(word, false, size))));
            const min = Math.max(headerWord, Math.min(longestWord, 120)) + pad * 2 + 1;
            const typical = lengths.length ? lengths[Math.floor(lengths.length * 0.85)]! : 0;
            return { min, want: Math.max(min, Math.min(typical, 210) + pad * 2 + 1), rigid: false };
          });
          return { wants, floor: wants.reduce((sum, w) => sum + (w.rigid ? w.want : w.min), 0) };
        };
        let { wants, floor } = plan();
        while (floor > width && size > 6.2) {
          size -= 0.3;
          headSize = Math.max(5.8, headSize - 0.2);
          ({ wants, floor } = plan());
        }
        const total = wants.reduce((sum, w) => sum + w.want, 0);
        if (total <= width) {
          widths = wants.map((w) => w.want + ((width - total) * w.want) / total);
        } else if (floor > width) {
          widths = wants.map((w) => ((w.rigid ? w.want : w.min) * width) / floor);
        } else {
          const flexible = wants.reduce((sum, w) => sum + (w.rigid ? 0 : w.want - w.min), 0);
          const share = flexible > 0 ? (width - floor) / flexible : 0;
          widths = wants.map((w) => (w.rigid ? w.want : w.min + (w.want - w.min) * Math.min(1, share)));
        }
      }
      const xs = widths.map((_, i) => left + widths.slice(0, i).reduce((sum, w) => sum + w, 0));

      const header = () => {
        doc.font("B").fontSize(headSize);
        const height = Math.max(...columns.map((column, i) => doc.heightOfString(column.title.toUpperCase(), { width: widths[i]! - pad * 2, characterSpacing: 0.4 }))) + 13;
        const y = doc.y;
        doc.rect(left, y, width, height).fill(ink);
        columns.forEach((column, i) => {
          text(column.title.toUpperCase(), xs[i]! + pad, y + 6.5, { width: widths[i]! - pad * 2, align: column.align ?? "left", bold: true, size: headSize, color: "#ffffff", characterSpacing: 0.4 });
        });
        doc.y = y + height;
      };
      const measure = (cells: string[], bold = false) =>
        Math.max(
          ...cells.map((cell, i) => {
            doc.font(pdfTextFont(cell, bold)).fontSize(size);
            return doc.heightOfString(pdfVisualText(cell) || " ", { width: widths[i]! - pad * 2, ...pdfTextFeatures(cell) });
          }),
        ) + 10;
      const draw = (cells: string[], y: number, height: number, bold = false) => {
        columns.forEach((column, i) => {
          const value = cells[i] ?? "";
          const align = column.align === "left" || !column.align ? (pdfTextFont(value) !== "R" ? "right" : "left") : column.align;
          text(value, xs[i]! + pad, y + 5, { width: widths[i]! - pad * 2, align, size, bold, color: ink });
        });
        doc.y = y + height;
      };

      ensure(60);
      header();
      rows.forEach((cells, index) => {
        const height = measure(cells);
        if (doc.y + height > limit()) {
          doc.addPage();
          header();
        }
        const y = doc.y;
        if (index % 2 === 1) doc.rect(left, y, width, height).fill(panel);
        draw(cells, y, height);
        doc.moveTo(left, doc.y).lineTo(right, doc.y).lineWidth(0.35).strokeColor(rule).stroke();
      });
      if (!rows.length) {
        text("—", left + pad, doc.y + 8, { width: width - pad * 2, size, color: faint });
        doc.y += 8;
      }
      if (options.totals) {
        const height = measure(options.totals, true) + 2;
        if (doc.y + height > limit()) {
          doc.addPage();
          header();
        }
        const y = doc.y;
        doc.moveTo(left, y).lineTo(right, y).lineWidth(1.4).strokeColor(red).stroke();
        draw(options.totals, y + 1, height, true);
      }
      doc.y += 14;
    },

    signatures(leftLabel, rightLabel) {
      ensure(70);
      doc.y += 34;
      const y = doc.y;
      const lineWidth = Math.min(220, width / 2 - 30);
      doc.moveTo(left, y).lineTo(left + lineWidth, y).lineWidth(0.6).strokeColor(ink).stroke();
      doc.moveTo(right - lineWidth, y).lineTo(right, y).lineWidth(0.6).strokeColor(ink).stroke();
      text(leftLabel, left, y + 5, { width: lineWidth, size: 8, color: muted });
      text(rightLabel, right - lineWidth, y + 5, { width: lineWidth, size: 8, color: muted });
      doc.y = y + 24;
    },

    closing(question, sender) {
      doc.font("R").fontSize(9.5);
      ensure(doc.heightOfString(question, { width, lineGap: 1.5 }) + 36);
      text(question, left, doc.y, { width, size: 9.5, color: body, lineGap: 1.5 });
      text("Mit freundlichen Grüßen", left, doc.y + 8, { width, size: 9.5, color: body });
      text(sender, left, doc.y + 1, { width, size: 9.5, color: ink, bold: true });
    },

    async end() {
      doc.removeListener("pageAdded", runningHeader);
      const columns = [
        [companyName, ...splitAddress(company.address)],
        [phone, company.email ?? "", company.website ?? ""],
        company.iban ? [company.bank ?? labels.bank, `IBAN ${groupedIban(company.iban)}`, company.bic ? `BIC ${company.bic}` : ""] : [],
        [
          company.managingDirector ? `${labels.director} ${company.managingDirector}` : "",
          company.register ?? "",
          company.vatId ? `${labels.vat} ${company.vatId}` : "",
          company.taxNumber ? `${labels.tax} ${company.taxNumber}` : "",
        ],
      ].map((lines) => lines.filter(Boolean)).filter((lines) => lines.length);
      const range = doc.bufferedPageRange();
      for (let page = range.start; page < range.start + range.count; page += 1) {
        doc.switchToPage(page);
        doc.page.margins.bottom = 0;
        const top = doc.page.height - FOOTER_HEIGHT;
        doc.moveTo(left, top).lineTo(right, top).lineWidth(0.5).strokeColor(rule).stroke();
        // Each column as wide as its longest line, the space left shared out.
        const gutter = 12;
        const natural = columns.map((lines) => Math.max(...lines.map((line, j) => {
          doc.font(pdfTextFont(line, j === 0)).fontSize(6.8);
          return rtl ? doc.widthOfString(pdfVisualText(line), pdfTextFeatures(line)) : doc.widthOfString(line);
        })));
        const spare = Math.max(width - gutter * (columns.length - 1) - natural.reduce((sum, w) => sum + w, 0), 0) / Math.max(columns.length, 1);
        let x = left;
        columns.forEach((lines, i) => {
          const colWidth = natural[i]! + spare;
          const colX = rtl ? right - (x - left) - colWidth - 2 : x;
          lines.forEach((line, j) => {
            text(line, colX, top + 10 + j * 10, { width: colWidth + 2, align: rtl ? "right" : "left", size: 6.8, bold: i === 0 && j === 0, color: i === 0 && j === 0 ? ink : muted, lineBreak: false });
          });
          x += colWidth + gutter;
        });
        text(pageLabel(page - range.start + 1, range.count), left, doc.page.height - 20, { width, align: rtl ? "left" : "right", size: 6.8, color: faint, lineBreak: false });
      }
      doc.end();
      return done;
    },
  };
  return kit;
}
