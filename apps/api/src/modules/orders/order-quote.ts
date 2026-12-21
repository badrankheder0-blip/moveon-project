import { SERVICE_LABELS, confirmDeadline, formatDeadline } from "@mon/core";
import { db, schema } from "@mon/db";
import { companyForOrder } from "./company.js";
import { and, eq, isNotNull, isNull, lte } from "drizzle-orm";

import { dayDe, euroDe } from "../../lib/pdf.js";
import { createKitDocument } from "../../lib/pdf-kit.js";
import { greetingName } from "../../lib/names.js";
import { logger } from "../../lib/logger.js";
import { feedRoom, publishToMany } from "../../realtime/gateway.js";
import { lineParts } from "../invoices/invoices.service.js";
import { companyDetails } from "../sales-quotes/sales-quotes.service.js";
import { bundleOrders, bundleSums } from "./order-bundles.js";
import { sendQuoteMail } from "./order-mail.js";
import { paymentPreference } from "./payment-details.js";
import { markQuoteSent, priceView } from "./orders.admin.js";
import { confirmWithinHours, type RequestContext } from "./orders.service.js";
import { arrivalWindowDe } from "../../lib/arrival-window.js";

const { orderBundles, orderQuoteDocuments, orders } = schema;
type Order = typeof orders.$inferSelect;
type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
type QuoteDocument = typeof orderQuoteDocuments.$inferSelect;

/** The documents are German: the service's German name. */
const SERVICES: Record<Order["serviceType"], string> = {
  moving: SERVICE_LABELS.moving.de,
  cleaning: SERVICE_LABELS.cleaning.de,
  disposal: SERVICE_LABELS.disposal.de,
  renovation: SERVICE_LABELS.renovation.de,
};

export function hasPricedOrderQuote(order: Order): boolean {
  return Boolean(order.priceBreakdown?.lines.length);
}

/**
 * The PDF a booking gets: an order confirmation once the booking stands, an
 * offer while the office still checks it. Same letterhead as every other
 * document (lib/pdf-kit.ts). Every position is listed with its amount, the
 * same lines the customer's account and the dashboard show.
 */
export async function renderQuote(order: Order, issuedAt: Date, tx?: Tx) {
  const [company, bundle] = await Promise.all([
    companyDetails(tx),
    order.bundleId ? (tx ?? db).select().from(orderBundles).where(eq(orderBundles.id, order.bundleId)).limit(1).then((rows) => rows[0] ?? null) : null,
  ]);
  const price = priceView(order);
  const confirmed = order.status === "confirmed" || order.status === "completed";
  const done = order.status === "completed";
  // A cancelled booking is printed as what it is now: a cancellation with the fee
  // and what was paid, never as an offer or a confirmation.
  const cancelled = order.status === "cancelled";
  const service = SERVICES[order.serviceType];
  const title = cancelled ? "Stornobestätigung" : confirmed ? "Auftragsbestätigung" : "Angebot";
  const kit = await createKitDocument({ title, number: order.reference, company, issuedAt });
  const issued = new Intl.DateTimeFormat("de-DE", { dateStyle: "medium", timeZone: "Europe/Berlin" }).format(issuedAt);
  const time = [dayDe(order.scheduledDate), arrivalWindowDe(order.scheduledTime)].filter(Boolean).join(", ");
  const customerCompany = await companyForOrder(order);

  kit.letterhead();
  kit.addressBlock({
    recipient: [customerCompany ?? "", order.contactName, ...order.originAddress.split(/,\s*/)].filter(Boolean),
    meta: [
      [confirmed || cancelled ? "Auftragsnr." : "Angebotsnr.", order.reference],
      ["Datum", issued],
      ...(bundle ? ([["Buchung", bundle.reference]] as [string, string][]) : []),
    ],
  });
  kit.title(`${title} · ${service}`, cancelled ? "STORNIERT" : done ? "AUSGEFÜHRT" : confirmed ? "BESTÄTIGT" : undefined);

  const name = greetingName(order.contactFirstName, order.contactName);
  kit.paragraph(`Guten Tag ${name || order.contactName},`, { gap: 4 });
  kit.paragraph(
    cancelled
      ? "hiermit bestätigen wir die Stornierung Ihres Auftrags. Der Termin ist wieder freigegeben. Die gebuchten Leistungen finden Sie unten zur Übersicht."
      : confirmed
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

  // Every position with what it costs, as the customer's account and the
  // dashboard show it: the same lines, the same amounts.
  kit.table(
    [
      { title: "Leistung", width: 0 },
      { title: "Menge", width: 130, align: "right" },
      { title: "Betrag brutto", width: 78, align: "right" },
    ],
    [
      ...price.lines.map((line) => {
        const part = lineParts({ key: line.key, params: line.params, amount: line.gross });
        return { cells: [part.label, part.detail ?? "", euroDe(line.gross)] };
      }),
      ...(price.discount ? [{ cells: [`Rabattcode ${price.discount.code}`, "", `− ${euroDe(price.discount.gross)}`] }] : []),
    ],
  );

  const rate = Number(price.vatRate).toLocaleString("de-DE");
  const deposit = Number(order.depositAmount) || 0;
  if (cancelled) {
    const fee = Number(order.cancellationFee) || 0;
    const paid = Number(order.paidAmount) || 0;
    const back = Math.round((paid - fee) * 100) / 100;
    kit.totals([
      { label: "Gesamtpreis (storniert)", value: euroDe(price.totalGross) },
      { label: "Stornogebühr", value: euroDe(fee), strong: true },
      ...(paid > 0 ? [{ label: "Bereits bezahlt", value: euroDe(paid) }] : []),
      ...(back > 0 ? [{ label: "Wird erstattet", value: euroDe(back), strong: true, accent: true }] : []),
      ...(back < 0 ? [{ label: "Noch offen", value: euroDe(-back), strong: true, accent: true }] : []),
    ]);
    const contact = [company.phone ? `telefonisch unter ${company.phone}` : "", company.email ? `per E-Mail an ${company.email}` : ""].filter(Boolean).join(" oder ");
    kit.closing(`Bei Fragen erreichen Sie uns ${contact || "jederzeit über Ihr Kundenkonto"}.`, `Ihr Team von ${company.name}`);
    return { filename: `Stornobestaetigung-${order.reference}.pdf`, data: await kit.end() };
  }
  kit.totals([
    { label: "Nettobetrag", value: euroDe(Number(price.totalGross) - Number(price.vatAmount)) },
    { label: `Umsatzsteuer ${rate} %`, value: euroDe(price.vatAmount) },
    { label: "Gesamtpreis", value: euroDe(price.totalGross), strong: true },
    ...(deposit > 0 && !bundle ? [{ label: "Anzahlung", value: euroDe(deposit), strong: true, accent: true, hint: "im Gesamtpreis enthalten" }] : []),
    ...(deposit > 0 && bundle ? [{ label: "Anteil an der Anzahlung", value: euroDe(deposit) }] : []),
    ...((Number(order.paidAmount) || 0) > 0
      ? [
          { label: "Bereits bezahlt", value: euroDe(Number(order.paidAmount)) },
          { label: "Noch offen", value: euroDe(Math.max(Number(price.totalGross) - Number(order.paidAmount), 0)) },
        ]
      : []),
  ]);

  const due = Math.max(deposit - (Number(order.paidAmount) || 0), 0);
  const preference = paymentPreference(order);
  // The bundle's one deposit matters while it is still to be paid; on a done,
  // cancelled or paid-up order the note would only send the customer looking.
  const bundleDepositOpen = bundle && !done && !cancelled && bundleSums(await bundleOrders(bundle.id)).depositDue > 0;
  const paidUp = (Number(order.paidAmount) || 0) > 0 && Math.round((Number(order.paidAmount) || 0) * 100) >= Math.round(Number(price.totalGross) * 100);
  if (paidUp) {
    // Same word as the account and the dashboard pill: nothing is left to pay.
    kit.callout("Vollständig bezahlt", `Der Gesamtbetrag von ${euroDe(price.totalGross)} ist bei uns eingegangen. Vielen Dank!`);
  } else if (bundleDepositOpen) {
    kit.callout(
      `Teil Ihrer Buchung ${bundle.reference}`,
      "Diese Leistung haben Sie zusammen mit weiteren Leistungen gebucht. Die Anzahlung zahlen Sie nur einmal für alle Leistungen gemeinsam – Betrag und Zahlungsdaten finden Sie in der Buchungsübersicht, die Sie per E-Mail erhalten.",
    );
  } else if (!bundle && confirmed && !done && deposit > 0 && due <= 0) {
    kit.callout("Anzahlung erhalten", `Die Anzahlung von ${euroDe(deposit)} ist bei uns eingegangen. Vielen Dank! Den Restbetrag stellen wir nach der Ausführung in Rechnung.`);
  } else if (!bundle && confirmed && due > 0 && preference === "online") {
    kit.callout("Online-Zahlung", `Sie haben die Online-Zahlung gewählt. Die Anzahlung von ${euroDe(due)} können Sie jederzeit in Ihrem Kundenkonto bezahlen.`);
  } else if (!bundle && confirmed && due > 0 && preference === "cash") {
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
    // Same promise as the booking page and the "received" email: the admin's
    // confirmation time counted from when the booking came in.
    const by = formatDeadline(confirmDeadline(order.createdAt, await confirmWithinHours(tx ?? db)), "de");
    kit.paragraph(`Wir prüfen Ihre Angaben und melden uns spätestens bis ${by} mit der Bestätigung. Erst danach ist eine Anzahlung fällig.`, { muted: true });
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

/**
 * The booking's PDF as it stands now: the same prices, status and payments the
 * customer's account and the dashboard show. (A copy of each document sent by
 * email stays in order_quote_documents.)
 */
export async function orderQuoteFile(order: Order): Promise<{ filename: string; data: Buffer }> {
  return renderQuote(order, new Date());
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
