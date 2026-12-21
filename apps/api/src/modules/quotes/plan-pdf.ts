import { formatCurrency } from "@mon/core";
import { db, schema } from "@mon/db";
import { inArray } from "drizzle-orm";
import { z } from "zod";

import { AppError } from "../../lib/errors.js";
import { createKitDocument, kitColors } from "../../lib/pdf-kit.js";
import { pdfPlainText, pdfTextFeatures, pdfTextFont } from "../../lib/pdf-brand.js";
import { companyDetails } from "../sales-quotes/sales-quotes.service.js";
import { planCopy } from "./plan-copy.js";

const { quotes } = schema;

const short = (max: number) => z.string().trim().max(max);

/**
 * What the planner sends to print its plan. The words are the customer's own
 * language, already written by the planner; the prices are not taken from
 * here at all — each priced service names its stored quote, and the figures
 * are read from that row.
 */
export const planPdfSchema = z.object({
  locale: z.enum(["de", "en", "ar", "tr"]),
  customer: z.object({ name: short(160), email: short(200) }).partial().optional(),
  text: z.object({
    title: short(120),
    intro: short(600),
    number: short(40),
    date: short(40),
    customer: short(40),
    price: short(60),
    total: short(80),
    beforeDiscount: short(80),
    /** The planner's line for an applied code; the amount comes from the quote. */
    discount: short(160),
    vatNote: short(160),
    pendingNote: short(400),
    closing: short(600),
    servicesTitle: short(80),
  }),
  blocks: z
    .array(
      z.object({
        title: short(120),
        rows: z.array(z.tuple([short(80), short(800)])).max(24),
        quoteId: z.string().uuid().optional(),
        /** For a service priced later: what happens instead of a price. */
        pending: z.array(short(300)).max(6).optional(),
      }),
    )
    .min(1)
    .max(14),
});

export type PlanPdfInput = z.infer<typeof planPdfSchema>;

// Western digits in every language: the Arabic-Indic ones do not survive the
// PDF's right-to-left layout of mixed lines.
const LOCALE_TAG = { de: "de-DE", en: "en-GB", ar: "ar-SY-u-nu-latn", tr: "tr-TR" } as const;

// PDFKit shapes a mixed Arabic line as a single right-to-left run. Keep
// numbers, time ranges and Latin words readable inside that run. Separators
// between different fields (· and ×) must stay outside the reversed text.
function planVisual(text: string) {
  if (!/\p{Script=Arabic}/u.test(text)) return text;
  return text
    .replace(/[٠-٩۰-۹]/g, (digit) => String(digit.charCodeAt(0) & 15))
    .replace(/٫/g, ".").replace(/٬/g, ",")
    .replace(/[()]/g, (c) => c === "(" ? ")" : "(")
    .replace(/[\p{Script=Latin}0-9²³@€$%+#&_]+(?:[.,:\/\-–' ]+[\p{Script=Latin}0-9²³@€$%+#&_]+)*/gu, (run) => Array.from(run).reverse().join(""));
}

/**
 * The plan as a document: the company letterhead, each service with its
 * details and its price, the total with any discount — the planner's review
 * screen, laid out as an offer rather than printed as a web page.
 */
export async function renderPlanPdf(input: PlanPdfInput, userId: string | undefined): Promise<Buffer> {
  const ids = [...new Set(input.blocks.map((block) => block.quoteId).filter((id): id is string => Boolean(id)))];
  const rows = ids.length ? await db.select().from(quotes).where(inArray(quotes.id, ids)) : [];
  const byId = new Map(rows.map((row) => [row.id, row]));
  for (const id of ids) {
    const row = byId.get(id);
    // Someone else's quote is not printed, as GET /api/quotes/:id would not show it.
    if (!row || (row.userId && row.userId !== userId)) throw AppError.notFound("Quote");
  }

  const rtl = input.locale === "ar";
  const tag = LOCALE_TAG[input.locale];
  const copy = planCopy(input.locale);
  const money = (value: number) => pdfPlainText(formatCurrency(value, input.locale));
  const issuedAt = new Date();
  const number = `${issuedAt.toISOString().slice(2, 10).replace(/-/g, "")}-${(ids[0] ?? crypto.randomUUID()).slice(0, 4).toUpperCase()}`;

  const company = await companyDetails();
  const kit = await createKitDocument({ title: input.text.title, number, company, issuedAt, locale: input.locale });
  const { doc, left, right, width } = kit;
  const { ink, body, muted, faint, red, rule, panel } = kitColors;

  /** One line or paragraph, set in the reading direction of the plan. */
  const write = (
    value: string,
    x: number,
    y: number,
    options: { width: number; size?: number; bold?: boolean; color?: string; align?: "left" | "right" | "center"; lineGap?: number },
  ) => {
    const { size = 9.5, bold = false, color = body, align, lineGap = 1, width: boxWidth } = options;
    value = pdfPlainText(value);
    doc.font(pdfTextFont(value, bold)).fontSize(size).fillColor(color);
    doc.text(planVisual(value), x, y, {
      width: boxWidth,
      align: align ?? (rtl ? "right" : "left"),
      lineGap,
      ...pdfTextFeatures(value),
    });
  };
  const heightOf = (raw: string, boxWidth: number, size = 9.5, bold = false) => {
    const value = pdfPlainText(raw);
    doc.font(pdfTextFont(value, bold)).fontSize(size);
    return doc.heightOfString(planVisual(value), { width: boxWidth, lineGap: 1, ...pdfTextFeatures(value) });
  };

  const section = (title: string, price?: string) => {
    const priceWidth = price ? 150 : 0;
    const titleHeight = heightOf(title, width - 11 - priceWidth, 12, true);
    kit.ensure(titleHeight + 55);
    doc.y += 8;
    const y = doc.y;
    doc.rect(rtl ? right - 3 : left, y + 1, 3, 13).fill(red);
    write(title, rtl ? left + priceWidth : left + 11, y, { width: width - 11 - priceWidth, bold: true, size: 12, color: ink });
    if (price) write(price, rtl ? left : right - priceWidth, y, { width: priceWidth, bold: true, size: 12, color: ink, align: rtl ? "left" : "right" });
    const end = Math.max(doc.y, y + titleHeight, y + 15) + 4;
    doc.moveTo(left, end).lineTo(right, end).lineWidth(0.5).strokeColor(rule).stroke();
    doc.y = end + 9;
  };

  const facts = (pairs: [string, string][]) => {
    const labelWidth = 140;
    const valueWidth = width - labelWidth - 14;
    for (const [label, raw] of pairs) {
      const value = raw.trim() || "—";
      const height = Math.max(heightOf(value, valueWidth), heightOf(label, labelWidth, 8.5), 12);
      kit.ensure(height + 8);
      const y = doc.y;
      write(label, rtl ? right - labelWidth : left, y + 0.5, { width: labelWidth, size: 8.5, color: muted });
      write(value, rtl ? left : left + labelWidth + 14, y, { width: valueWidth, color: value === "—" ? faint : ink });
      doc.y = y + height + 5;
    }
  };

  // The same cost lines as the planner's review: what each amount is for,
  // how it adds up to the total, the net and VAT it contains, and the deposit.
  const costs = (quote: (typeof rows)[number]) => {
    const amountWidth = 90;
    const detailWidth = 170;
    const labelWidth = width - amountWidth - detailWidth - 27;
    const row = (label: string, detail: string, value: string, opts: { bold?: boolean; color?: string } = {}) => {
      const height = Math.max(heightOf(label, labelWidth, 8.5, opts.bold), heightOf(detail, detailWidth, 8), heightOf(value, amountWidth, 8.5, opts.bold), 11);
      kit.ensure(height + 6);
      const y = doc.y;
      write(label, rtl ? right - labelWidth - 11 : left + 11, y, { width: labelWidth, size: 8.5, color: opts.color ?? body, bold: opts.bold === true });
      if (detail) write(detail, rtl ? left + amountWidth + 8 : left + 11 + labelWidth + 8, y + 0.5, { width: detailWidth, size: 8, color: muted });
      write(value, rtl ? left : right - amountWidth, y, { width: amountWidth, size: 8.5, color: opts.color ?? ink, bold: opts.bold === true, align: rtl ? "left" : "right" });
      doc.y = y + height + 3;
    };
    doc.y += 2;
    for (const line of quote.breakdown.lines) {
      const part = copy.line(line.key, line.params ?? {}, line.amount);
      const value = Number.parseFloat(line.amount);
      row(part.label, part.detail, value < 0 ? `−${money(Math.abs(value))}` : money(value));
    }
    kit.ensure(Number.parseFloat(quote.depositAmount) > 0 ? 78 : 60);
    doc.moveTo(rtl ? left : left + 11, doc.y + 1).lineTo(rtl ? right - 11 : right, doc.y + 1).lineWidth(0.4).strokeColor(rule).stroke();
    doc.y += 5;
    // The lines are gross and add up to the total; net and VAT are what
    // the total contains, so they come after it, not before as a subtotal.
    row(copy.total, "", money(Number.parseFloat(quote.totalGross)), { bold: true });
    row(copy.net, "", money(Number.parseFloat(quote.netAmount)), { color: muted });
    row(copy.vat(Number.parseFloat(quote.vatRate ?? "19")), "", money(Number.parseFloat(quote.vatAmount)), { color: muted });
    if (Number.parseFloat(quote.depositAmount) > 0) row(copy.deposit, "", money(Number.parseFloat(quote.depositAmount)), { color: muted });
    doc.y += 6;
  };

  const note = (lines: string[]) => {
    const value = lines.join("\n");
    const height = heightOf(value, width - 28, 9) + 18;
    kit.ensure(height + 8);
    const top = doc.y + 2;
    doc.roundedRect(left, top, width, height, 5).fill("#fff8e1");
    write(value, left + 14, top + 9, { width: width - 28, size: 9, color: body });
    doc.y = top + height + 8;
  };

  // ── Letterhead, who it is for, the title ───────────────────────────────
  kit.letterhead();
  const date = pdfPlainText(new Intl.DateTimeFormat(tag, { dateStyle: "medium", timeZone: "Europe/Berlin" }).format(issuedAt));
  const recipient = [input.customer?.name ?? "", input.customer?.email ?? ""].filter((line) => line.trim());
  kit.addressBlock({
    recipient,
    wrapMetaValues: true,
    meta: [
      [input.text.number, number],
      [input.text.date, date],
    ],
  });

  const titleY = doc.y;
  write(input.text.title, left, titleY, { width, bold: true, size: 20, color: ink });
  const titleEnd = doc.y;
  doc.moveTo(rtl ? right - 36 : left, titleEnd + 5).lineTo(rtl ? right : left + 36, titleEnd + 5).lineWidth(2).strokeColor(red).stroke();
  doc.y = titleEnd + 16;
  write(input.text.intro, left, doc.y, { width, size: 10, color: body, lineGap: 2 });
  doc.y += 10;

  // ── One section per service ────────────────────────────────────────────
  const priced: Array<{ title: string; amount: number }> = [];
  let discount: { amount: number; code: string } | null = null;

  for (const block of input.blocks) {
    const quote = block.quoteId ? byId.get(block.quoteId) : undefined;
    const amount = quote ? Number.parseFloat(quote.totalGross) : null;
    // Keep short services with their price and deposit when a preceding
    // service has used most of the page. Longer sections can flow as usual.
    if (quote) kit.ensure(Math.min(315, 117 + block.rows.length * 20 + quote.breakdown.lines.length * 17));
    section(block.title, amount !== null ? money(amount) : undefined);
    facts(block.rows);
    if (quote && amount !== null) costs(quote);
    if (quote && amount !== null) {
      const line = quote.breakdown.lines.find((entry) => entry.key === "line.discount_code");
      const off = line ? Math.abs(Number.parseFloat(line.amount)) : 0;
      // The overview lists each service at its full price, then the discount once.
      // Two cleanings or clearances are told apart by where they are.
      const twin = input.blocks.filter((other) => other.title === block.title).length > 1;
      const place = block.rows[0]?.[1]?.split(",")[0];
      priced.push({ title: twin && place ? `${block.title} · ${place}` : block.title, amount: amount + off });
      if (line && !discount) discount = { amount: off, code: String(line.params?.code ?? "") };
    }
    if (block.pending?.length) note(block.pending);
  }

  // ── The price, all services together ───────────────────────────────────
  if (priced.length) {
    const total = priced.reduce((sum, entry) => sum + entry.amount, 0) - (discount?.amount ?? 0);
    const lines: Array<{ label: string; value: string; tone?: "muted" | "discount" }> = priced.map((entry) => ({ label: entry.title, value: money(entry.amount) }));
    if (discount) {
      lines.push({ label: input.text.beforeDiscount, value: money(total + discount.amount), tone: "muted" });
      // The label is the planner's own line ("WILLKOMMEN10: 10 % off the move"); the amount is the quote's.
      lines.push({ label: input.text.discount || discount.code, value: `−${money(discount.amount)}`, tone: "discount" });
    }

    const boxWidth = 300;
    const summary = lines.map((line) => ({
      ...line,
      height: Math.max(12, heightOf(line.label, boxWidth - 110, 9.5, line.tone === "discount")) + 5,
    }));
    kit.ensure(summary.reduce((sum, line) => sum + line.height, 0) + 100);
    doc.y += 10;
    section(input.text.servicesTitle);
    const x = rtl ? left : right - boxWidth;
    for (const line of summary) {
      kit.ensure(line.height + 50);
      const y = doc.y;
      const color = line.tone === "discount" ? "#065f46" : line.tone === "muted" ? muted : body;
      write(line.label, rtl ? x + 110 : x, y, { width: boxWidth - 110, size: 9.5, color, bold: line.tone === "discount" });
      write(line.value, rtl ? x : x + boxWidth - 110, y, { width: 110, size: 9.5, color, align: rtl ? "left" : "right", bold: line.tone === "discount" });
      doc.y = y + line.height;
    }
    const y = doc.y + 4;
    doc.roundedRect(x, y, boxWidth, 34, 5).fill(ink);
    write(input.text.total, rtl ? x + 140 : x + 12, y + 7, { width: boxWidth - 152, bold: true, size: 10, color: "#ffffff" });
    write(input.text.vatNote, rtl ? x + 140 : x + 12, y + 20, { width: boxWidth - 152, size: 7, color: "#c9cdc8" });
    write(money(total), rtl ? x + 12 : x + 140, y + 8, { width: boxWidth - 152, bold: true, size: 15, color: "#ffffff", align: rtl ? "left" : "right" });
    doc.y = y + 46;
  }

  if (input.blocks.some((block) => block.pending?.length)) {
    kit.ensure(heightOf(input.text.pendingNote, width, 8.5) + 8);
    write(input.text.pendingNote, left, doc.y, { width, size: 8.5, color: muted });
    doc.y += 8;
  }

  // ── How it goes on ─────────────────────────────────────────────────────
  const closingHeight = heightOf(input.text.closing, width - 28, 9.5) + 20;
  kit.ensure(closingHeight + 10);
  const top = doc.y + 6;
  doc.roundedRect(left, top, width, closingHeight, 6).fill(panel);
  write(input.text.closing, left + 14, top + 10, { width: width - 28, size: 9.5, color: body, lineGap: 1.5 });
  doc.y = top + closingHeight + 10;

  return kit.end();
}
