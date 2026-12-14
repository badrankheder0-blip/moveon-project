import { db, schema } from "@mon/db";
import { and, desc, eq, isNotNull, isNull, lte, sql } from "drizzle-orm";

import { dayDe, euroDe } from "../../lib/pdf.js";
import { createKitDocument } from "../../lib/pdf-kit.js";
import { greetingName } from "../../lib/names.js";
import { logger } from "../../lib/logger.js";
import { feedRoom, publishToMany } from "../../realtime/gateway.js";
import { lineLabel } from "../invoices/invoices.service.js";
import { companyDetails } from "../sales-quotes/sales-quotes.service.js";
import { sendQuoteMail } from "./order-mail.js";
import { paymentPreference } from "./payment-details.js";
import { markQuoteSent, priceView } from "./orders.admin.js";
import type { RequestContext } from "./orders.service.js";

const { orderBundles, orderQuoteDocuments, orders } = schema;
type Order = typeof orders.$inferSelect;
type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
type QuoteDocument = typeof orderQuoteDocuments.$inferSelect;

const SERVICES: Record<Order["serviceType"], string> = {
  moving: "Umzug",
  cleaning: "Reinigung",
  disposal: "Entrümpelung",
  renovation: "Renovierung",
};

export function hasPricedOrderQuote(order: Order): boolean {
  return Boolean(order.priceBreakdown?.lines.length);
}

/**
 * The PDF a booking gets: an order confirmation once the booking stands, an
 * offer while the office still checks it. Same letterhead as every other
 * document (lib/pdf-kit.ts). The positions are listed without single prices:
 * the customer books the job at its total, as the planner showed it.
 */
export async function renderQuote(order: Order, issuedAt: Date, tx?: Tx) {
  const [company, bundle] = await Promise.all([
    companyDetails(tx),
    order.bundleId ? (tx ?? db).select().from(orderBundles).where(eq(orderBundles.id, order.bundleId)).limit(1).then((rows) => rows[0] ?? null) : null,
  ]);
  const price = priceView(order);
  const confirmed = order.status === "confirmed" || order.status === "completed";
  const service = SERVICES[order.serviceType];
  const title = confirmed ? "Auftragsbestätigung" : "Angebot";
  const kit = await createKitDocument({ title, number: order.reference, company, issuedAt });
  const issued = new Intl.DateTimeFormat("de-DE", { dateStyle: "medium", timeZone: "Europe/Berlin" }).format(issuedAt);
  const time = [dayDe(order.scheduledDate), order.scheduledTime ? `${order.scheduledTime.slice(0, 5)} Uhr` : ""].filter(Boolean).join(", ");
  const customerCompany = order.answers?.company?.value?.trim();

  kit.letterhead();
  kit.addressBlock({
    recipient: [customerCompany ?? "", order.contactName, ...order.originAddress.split(/,\s*/)].filter(Boolean),
    meta: [
      [confirmed ? "Auftragsnr." : "Angebotsnr.", order.reference],
      ["Datum", issued],
      ...(bundle ? ([["Buchung", bundle.reference]] as [string, string][]) : []),
    ],
  });
  kit.title(`${title} · ${service}`, confirmed ? "BESTÄTIGT" : undefined);

  const name = greetingName(order.contactFirstName, order.contactName);
  kit.paragraph(`Guten Tag ${name || order.contactName},`, { gap: 4 });
  kit.paragraph(
    confirmed
      ? "vielen Dank für Ihren Auftrag. Hiermit bestätigen wir Termin und Leistungen verbindlich."
      : "vielen Dank für Ihre Anfrage. Gerne bieten wir Ihnen die nachfolgenden Leistungen an. Der Termin wird mit unserer Bestätigung verbindlich.",
    { gap: 14 },
  );

  const isMove = order.serviceType === "moving" || order.serviceType === "disposal";
  // Street over town, as an address is read.
  const lines = (address: string) => address.split(/,\s*/).join("\n");
  kit.facts([
    ["Termin", [time, dayDe(order.scheduledSecondDate) ? `Folgetag ${dayDe(order.scheduledSecondDate)}` : ""].filter(Boolean).join("\n")],
    [isMove ? "Abholadresse" : "Einsatzort", lines(order.originAddress)],
    ...(order.destinationAddress ? ([["Zieladresse", lines(order.destinationAddress)]] as [string, string][]) : [["Telefon", order.contactPhone] as [string, string]]),
  ], 3, [0.9, 1, 1]);

  kit.table(
    [{ title: "Leistungsumfang", width: 0 }],
    [
      ...price.lines.map((line) => ({ cells: [lineLabel({ key: line.key, params: line.params, amount: line.gross }, { showUnitRate: false })] })),
      ...(price.discount ? [{ cells: [`Rabattcode ${price.discount.code} berücksichtigt`] }] : []),
    ],
  );

  const rate = Number(price.vatRate).toLocaleString("de-DE");
  const deposit = Number(order.depositAmount) || 0;
  kit.totals([
    { label: "Nettobetrag", value: euroDe(Number(price.totalGross) - Number(price.vatAmount)) },
    { label: `Umsatzsteuer ${rate} %`, value: euroDe(price.vatAmount) },
    { label: "Gesamtpreis", value: euroDe(price.totalGross), strong: true },
    ...(deposit > 0 && !bundle ? [{ label: "Anzahlung", value: euroDe(deposit), strong: true, accent: true, hint: "im Gesamtpreis enthalten" }] : []),
    ...(deposit > 0 && bundle ? [{ label: "Anteil an der Anzahlung", value: euroDe(deposit) }] : []),
  ]);

  const due = Math.max(deposit - (Number(order.paidAmount) || 0), 0);
  const preference = paymentPreference(order);
  if (bundle) {
    kit.callout(
      `Teil Ihrer Buchung ${bundle.reference}`,
      "Diese Leistung haben Sie zusammen mit weiteren Leistungen gebucht. Die Anzahlung zahlen Sie nur einmal für alle Leistungen gemeinsam – Betrag und Zahlungsdaten finden Sie in der Buchungsübersicht, die Sie per E-Mail erhalten.",
    );
  } else if (confirmed && deposit > 0 && due <= 0) {
    kit.callout("Anzahlung erhalten", `Die Anzahlung von ${euroDe(deposit)} ist bei uns eingegangen. Vielen Dank! Den Restbetrag stellen wir nach der Ausführung in Rechnung.`);
  } else if (confirmed && due > 0 && preference === "online") {
    kit.callout("Online-Zahlung", `Sie haben die Online-Zahlung gewählt. Die Anzahlung von ${euroDe(due)} können Sie jederzeit in Ihrem Kundenkonto bezahlen.`);
  } else if (confirmed && due > 0 && preference === "cash") {
    kit.callout("Barzahlung", `Sie haben Barzahlung gewählt. Die Anzahlung von ${euroDe(due)} begleichen Sie am Termin.`);
  } else if (confirmed && due > 0) {
    await kit.payment({
      title: "Anzahlung überweisen",
      intro: "Den Restbetrag stellen wir nach der Ausführung in Rechnung.",
      amount: due,
      reference: order.reference,
      fallback: "Die Bankverbindung teilen wir Ihnen gesondert mit.",
    });
  } else if (!confirmed) {
    kit.paragraph("Wir prüfen Ihre Angaben und melden uns in der Regel innerhalb eines Werktags mit der Bestätigung. Erst danach ist eine Anzahlung fällig.", { muted: true });
  }

  const contact = [company.phone ? `telefonisch unter ${company.phone}` : "", company.email ? `per E-Mail an ${company.email}` : ""].filter(Boolean).join(" oder ");
  kit.closing(`Bei Fragen erreichen Sie uns ${contact || "jederzeit über Ihr Kundenkonto"}.`, `Ihr Team von ${company.name}`);

  const data = await kit.end();
  return { filename: `${confirmed ? "Auftragsbestaetigung" : "Angebot"}-${order.reference}.pdf`, data };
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
