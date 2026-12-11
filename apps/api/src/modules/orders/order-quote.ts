import { db, schema } from "@mon/db";
import { and, desc, eq, isNotNull, isNull, lte, sql } from "drizzle-orm";

import { dayDe, euroDe, startPdf } from "../../lib/pdf.js";
import { drawPdfBrandHeader, loadPdfBrandLogo, pdfBrand, pdfTextFeatures, pdfTextFont, registerPdfBrandFonts } from "../../lib/pdf-brand.js";
import { logger } from "../../lib/logger.js";
import { feedRoom, publishToMany } from "../../realtime/gateway.js";
import { lineLabel } from "../invoices/invoices.service.js";
import { companyDetails } from "../sales-quotes/sales-quotes.service.js";
import { sendQuoteMail } from "./order-mail.js";
import { markQuoteSent, priceView } from "./orders.admin.js";
import type { RequestContext } from "./orders.service.js";

const { orderQuoteDocuments, orders } = schema;
type Order = typeof orders.$inferSelect;
type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
type QuoteDocument = typeof orderQuoteDocuments.$inferSelect;

const TITLES: Record<Order["serviceType"], string> = {
  moving: "Umzugsangebot",
  cleaning: "Reinigungsangebot",
  disposal: "Angebot für Entrümpelung",
  renovation: "Renovierungsangebot",
};

export function hasPricedOrderQuote(order: Order): boolean {
  return Boolean(order.priceBreakdown?.lines.length);
}

async function renderQuote(order: Order, issuedAt: Date, tx?: Tx) {
  const [company, logo] = await Promise.all([
    companyDetails(tx),
    loadPdfBrandLogo(),
  ]);
  const price = priceView(order);
  const title = TITLES[order.serviceType];
  const { doc, done } = startPdf({
    margins: { top: 42, right: 50, bottom: 96, left: 50 },
    info: { Title: `${title} ${order.reference}`, Author: company.name, CreationDate: issuedAt },
  });
  registerPdfBrandFonts(doc);
  const left = doc.page.margins.left;
  const right = doc.page.width - doc.page.margins.right;
  const width = right - left;
  const { ink, muted, red, border } = pdfBrand;
  const issued = new Intl.DateTimeFormat("de-DE", { dateStyle: "medium", timeZone: "Europe/Berlin" }).format(issuedAt);
  const time = [dayDe(order.scheduledDate), order.scheduledTime ? `${order.scheduledTime.slice(0, 5)} Uhr` : ""].filter(Boolean).join(" · ");
  const dates = [time, dayDe(order.scheduledSecondDate)].filter(Boolean).join("\n");

  drawPdfBrandHeader(doc, {
    logo, companyName: company.name, title, subtitle: `${order.reference} · ${issued}`,
  });

  const details = [
    [["Kontaktperson", order.contactName], ["Termin", dates]],
    [[order.serviceType === "moving" || order.serviceType === "disposal" ? "Abholung" : "Einsatzort", order.originAddress], ["Zieladresse", order.destinationAddress]],
  ] as const;
  const gutter = 24;
  const colWidth = (width - gutter) / 2;
  let detailY = doc.y;
  for (const columns of details) {
    let endY = detailY;
    for (const [j, [label, value]] of columns.entries()) {
      if (!value) continue;
      const x = left + j * (colWidth + gutter);
      doc.font("B").fontSize(8.5).fillColor(muted).text(label, x, detailY, { width: colWidth });
      doc.font(pdfTextFont(value)).fontSize(11).fillColor(ink)
        .text(value, x, detailY + 14, { width: colWidth, ...pdfTextFeatures(value) });
      endY = Math.max(endY, doc.y);
    }
    detailY = endY + 14;
  }
  doc.y = detailY + 11;

  const labelWidth = width - 18;
  const tableHeader = () => {
    const y = doc.y;
    doc.font("Heading").fontSize(17).fillColor(ink).text("Leistungen", left, y, { width });
    doc.moveTo(left, doc.y + 5).lineTo(right, doc.y + 5).lineWidth(0.6).strokeColor(border).stroke();
    doc.y += 15;
  };
  const row = (label: string) => {
    const options = { width: labelWidth, ...pdfTextFeatures(label) };
    const font = pdfTextFont(label);
    const height = doc.font(font).fontSize(10.5).heightOfString(label, options);
    if (doc.y + height + 10 > doc.page.height - doc.page.margins.bottom) {
      doc.addPage();
      tableHeader();
    }
    const top = doc.y;
    doc.circle(left + 3, top + 7, 1.6).fill(red);
    doc.font(font).fontSize(10.5).fillColor(ink).text(label, left + 14, top, options);
    doc.y = top + height + 7;
  };

  tableHeader();
  for (const line of price.lines) {
    row(lineLabel({ key: line.key, params: line.params, amount: line.gross }, { showUnitRate: false }));
  }
  if (price.discount) row(`Rabatt ${price.discount.code} berücksichtigt`);

  const hasDeposit = Number(order.depositAmount) > 0;
  const summaryHeight = hasDeposit ? 96 : 49;
  if (doc.y + 8 + summaryHeight > doc.page.height - doc.page.margins.bottom) doc.addPage();
  const summaryTop = doc.y + 8;
  const amountWidth = 120;
  const summaryLabelWidth = width - amountWidth - 36;
  const amountX = right - amountWidth - 12;
  const amountOptions = { width: amountWidth, align: "right" } as const;
  if (hasDeposit) {
    doc.save().roundedRect(left, summaryTop, width, summaryHeight, 6).clip();
    doc.rect(left, summaryTop + 49, width, summaryHeight - 49).fill("#fff2f3");
    doc.restore();
  }
  doc.roundedRect(left, summaryTop, width, summaryHeight, 6).lineWidth(0.7).strokeColor(border).stroke();
  doc.font("B").fontSize(12).fillColor(ink).text("Gesamtpreis", left + 12, summaryTop + 10, { width: summaryLabelWidth });
  doc.font("R").fontSize(8.5).fillColor(muted)
    .text(`Darin ${euroDe(price.vatAmount)} MwSt. (${Number(price.vatRate).toLocaleString("de-DE")} %)`, left + 12, summaryTop + 28, { width: summaryLabelWidth });
  doc.font("Heading").fontSize(16).fillColor(hasDeposit ? ink : red)
    .text(euroDe(price.totalGross), amountX, summaryTop + 14, amountOptions);
  if (hasDeposit) {
    doc.font("B").fontSize(12).fillColor(ink)
      .text("Anzahlung", left + 12, summaryTop + 58, { width: summaryLabelWidth });
    doc.font("R").fontSize(8.5).fillColor(muted)
      .text("Im Gesamtpreis enthalten", left + 12, summaryTop + 76, { width: summaryLabelWidth });
    doc.font("Heading").fontSize(19).fillColor(red)
      .text(euroDe(order.depositAmount), amountX, summaryTop + 61, amountOptions);
  }

  const pages = doc.bufferedPageRange();
  for (let page = pages.start; page < pages.start + pages.count; page += 1) {
    doc.switchToPage(page);
    doc.page.margins.bottom = 0;
    const y = doc.page.height - 69;
    doc.moveTo(left, y).lineTo(right, y).lineWidth(0.5).strokeColor(border).stroke();
    doc.font(pdfTextFont(company.name, true)).fontSize(8).fillColor(ink)
      .text(company.name, left, y + 8, { width: width - 110, height: 12, ...pdfTextFeatures(company.name) });
    const contact = [company.address, company.email, company.phone].filter(Boolean).join(" · ");
    doc.font(pdfTextFont(contact)).fontSize(8).fillColor(muted)
      .text(contact, left, y + 20, { width: width - 110, height: 32, ...pdfTextFeatures(contact) });
    doc.font("R").text(`Seite ${page - pages.start + 1} / ${pages.count}`, right - 100, y + 8, { width: 100, align: "right" });
  }
  doc.end();
  return { filename: `Angebot-${order.reference}.pdf`, data: await done };
}

function mailSnapshot(order: Order): QuoteDocument["mail"] {
  const { contactName, contactFirstName, contactEmail, locale, scheduledDate, scheduledTime, totalGross, depositAmount } = order;
  return { contactName, contactFirstName, contactEmail, locale, scheduledDate, scheduledTime, totalGross, depositAmount };
}

export async function queueOrderQuote(tx: Tx, order: Order): Promise<void> {
  const now = new Date();
  const file = await renderQuote(order, now, tx);
  await tx.insert(orderQuoteDocuments).values({ orderId: order.id, ...file, mail: mailSnapshot(order), sendAfter: now });
}

export async function orderQuoteFile(order: Order): Promise<{ filename: string; data: Buffer }> {
  const [saved] = await db
    .select({ filename: orderQuoteDocuments.filename, data: orderQuoteDocuments.data })
    .from(orderQuoteDocuments)
    .where(eq(orderQuoteDocuments.orderId, order.id))
    .orderBy(sql`${orderQuoteDocuments.sentAt} desc nulls last`, desc(orderQuoteDocuments.createdAt))
    .limit(1);
  return saved ?? renderQuote(order, order.createdAt);
}

export async function sendOrderQuoteAgain(order: Order, context: RequestContext): Promise<boolean> {
  const file = await renderQuote(order, new Date());
  const sent = await sendQuoteMail(order, { filename: file.filename, content: file.data, contentType: "application/pdf" });
  if (!sent) return false;

  await db.transaction(async (tx) => {
    await tx.insert(orderQuoteDocuments).values({ orderId: order.id, ...file, mail: mailSnapshot(order), sentAt: new Date() });
    await tx.update(orderQuoteDocuments).set({ sendAfter: null })
      .where(and(eq(orderQuoteDocuments.orderId, order.id), isNull(orderQuoteDocuments.sentAt)));
    await markQuoteSent(order, context, tx);
  });
  return true;
}

const RETRY_DELAY = 15 * 60_000;

export async function deliverOrderQuote(order: Order): Promise<void> {
  if (order.status === "cancelled" || order.status === "completed") return;
  try {
    const now = new Date();
    const [file] = await db.update(orderQuoteDocuments)
      .set({ sendAfter: new Date(now.getTime() + RETRY_DELAY) })
      .where(and(eq(orderQuoteDocuments.orderId, order.id), isNull(orderQuoteDocuments.sentAt), lte(orderQuoteDocuments.sendAfter, now)))
      .returning();
    if (!file) return;

    const sent = await sendQuoteMail({ ...order, ...file.mail }, {
      filename: file.filename,
      content: file.data,
      contentType: "application/pdf",
    });
    if (!sent) return;

    await db.transaction(async (tx) => {
      await tx.update(orderQuoteDocuments).set({ sentAt: new Date() }).where(eq(orderQuoteDocuments.id, file.id));
      await markQuoteSent({ ...order, ...file.mail }, { actor: { isSystem: true } }, tx);
    });
    await publishToMany([feedRoom("orders.read"), `user:${order.userId}`, `order:${order.id}`], "order.status_changed", {
      id: order.id,
      reference: order.reference,
      status: order.status,
    });
  } catch (err) {
    logger.error({ err, orderId: order.id, reference: order.reference }, "Automatic order quote could not be sent");
  }
}

export async function retryOrderQuotes(now: Date): Promise<void> {
  const pending = await db.select({ order: orders })
    .from(orderQuoteDocuments)
    .innerJoin(orders, eq(orders.id, orderQuoteDocuments.orderId))
    .where(and(isNull(orderQuoteDocuments.sentAt), isNotNull(orderQuoteDocuments.sendAfter), lte(orderQuoteDocuments.sendAfter, now), eq(orders.status, "confirmed")))
    .orderBy(orderQuoteDocuments.sendAfter)
    .limit(25);
  for (const { order } of pending) await deliverOrderQuote(order);
}
