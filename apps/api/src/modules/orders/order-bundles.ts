import { SERVICE_LABELS, toLocale } from "@mon/core";
import { env } from "@mon/config";
import { db, schema } from "@mon/db";
import { companyForOrder } from "./company.js";
import { and, asc, eq, inArray, isNull, lte, or, sql } from "drizzle-orm";

import { AppError } from "../../lib/errors.js";
import { logger } from "../../lib/logger.js";
import { mailer } from "../../lib/mailer.js";
import { greetingName } from "../../lib/names.js";
import { dayDe, euroDe } from "../../lib/pdf.js";
import { createKitDocument } from "../../lib/pdf-kit.js";
import { companyDetails } from "../sales-quotes/sales-quotes.service.js";
import { bankDetailsFor, paymentPreference } from "./payment-details.js";
import { arrivalWindowDe } from "../../lib/arrival-window.js";

/**
 * Several services booked in one go.
 *
 * The planner opens a bundle before it books the first service and names it on
 * every order it creates. Each order stays whole on its own (confirmation, PDF,
 * invoice); the bundle adds one reference, one overview email with a PDF, and
 * one deposit for all of them, so the customer transfers once.
 *
 * The overview goes out once the office has confirmed (or cancelled) every
 * service of it, as the last confirmation is given; a worker sends any whose
 * send was missed.
 */

const { orderBundles, orders } = schema;
type Order = typeof orders.$inferSelect;
type Bundle = typeof orderBundles.$inferSelect;
type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

/** How long a bundle may wait for the planner before the worker sends it. */
const ABANDONED_AFTER = 5 * 60_000;
const RETRY_DELAY = 15 * 60_000;

const SERVICE_DE: Record<Order["serviceType"], string> = {
  moving: SERVICE_LABELS.moving.de,
  cleaning: SERVICE_LABELS.cleaning.de,
  disposal: SERVICE_LABELS.disposal.de,
  renovation: SERVICE_LABELS.renovation.de,
};

const round = (value: number) => Math.round(value * 100) / 100;

/**
 * A new group for a multi-service booking, or the customer's unused one.
 *
 * The planner opens a group before it books the services into it. A booking
 * that then failed, or a page left halfway, left an empty group behind, and
 * every retry opened another — each one using up a reference number
 * (12 of 60 groups were empty in testing). A customer's group that has no
 * order and was never sent is handed back instead, so there is at most one
 * empty group per customer. Groups are never deleted: references are
 * numbered by count, and a gap would hand out a number twice.
 */
export async function createBundle(userId: string): Promise<{ id: string; reference: string }> {
  return db.transaction(async (tx) => {
    // Serialises numbering, as order references are.
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext('order_bundles_reference'))`);
    const year = new Date().getUTCFullYear();
    const [unused] = await tx
      .select({ id: orderBundles.id, reference: orderBundles.reference })
      .from(orderBundles)
      .where(
        and(
          eq(orderBundles.userId, userId),
          isNull(orderBundles.sentAt),
          sql`extract(year from ${orderBundles.createdAt}) = ${year}`,
          sql`not exists (select 1 from ${orders} where ${orders.bundleId} = ${orderBundles.id})`,
        ),
      )
      .limit(1);
    if (unused) return unused;

    // The next number after the highest in use this year. Counting the rows
    // instead handed out a number that still existed once any group had been
    // deleted, and the booking failed with 409 (found in QA, 17.12.2026).
    const [row] = await tx
      .select({ top: sql<number>`coalesce(max(nullif(regexp_replace(${orderBundles.reference}, '^.*-', ''), '')::int), 0)` })
      .from(orderBundles)
      .where(sql`${orderBundles.reference} like ${`SB-${year}-%`}`);
    const reference = `SB-${year}-${String(Number(row?.top ?? 0) + 1).padStart(6, "0")}`;
    const [created] = await tx.insert(orderBundles).values({ reference, userId }).returning({ id: orderBundles.id, reference: orderBundles.reference });
    if (!created) throw AppError.internal("Booking could not be grouped.");
    return created;
  });
}

/** The bundle an order may join: the same customer's, and not sent yet. */
export async function bundleForOrder(tx: Tx, bundleId: string, userId: string): Promise<string> {
  const [bundle] = await tx
    .select({ id: orderBundles.id, userId: orderBundles.userId, sentAt: orderBundles.sentAt })
    .from(orderBundles)
    .where(eq(orderBundles.id, bundleId))
    .limit(1);
  if (!bundle || bundle.userId !== userId) throw AppError.notFound("Booking");
  return bundle.id;
}

export async function getBundle(id: string): Promise<Bundle | null> {
  const [bundle] = await db.select().from(orderBundles).where(eq(orderBundles.id, id)).limit(1);
  return bundle ?? null;
}

export async function bundleOrders(bundleId: string): Promise<Order[]> {
  return db
    .select()
    .from(orders)
    .where(eq(orders.bundleId, bundleId))
    .orderBy(asc(orders.scheduledDate), asc(orders.scheduledTime), asc(orders.createdAt));
}

/** What the bundle adds up to: the confirmed services carry the deposit. */
export function bundleSums(list: Order[]) {
  const active = list.filter((order) => order.status !== "cancelled");
  const counted = active.filter((order) => order.status !== "quoted");
  const sum = (rows: Order[], pick: (order: Order) => string | null) => round(rows.reduce((total, order) => total + (Number(pick(order)) || 0), 0));
  const deposit = sum(counted, (order) => order.depositAmount);
  const paidTowardsDeposit = round(counted.reduce((total, order) => total + Math.min(Number(order.paidAmount) || 0, Number(order.depositAmount) || 0), 0));
  return {
    active,
    counted,
    net: sum(active, (order) => order.netAmount),
    vat: sum(active, (order) => order.vatAmount),
    gross: sum(active, (order) => order.totalGross),
    deposit,
    paid: sum(counted, (order) => order.paidAmount),
    depositDue: round(Math.max(deposit - paidTowardsDeposit, 0)),
  };
}

/** "Königsallee 1 → Schadowstraße 10, 40212 Düsseldorf" when both are in one town. */
function route(origin: string, destination: string | null): string {
  if (!destination) return origin;
  const [fromStreet, ...fromTown] = origin.split(/,\s*/);
  const [toStreet, ...toTown] = destination.split(/,\s*/);
  return fromTown.join(", ") === toTown.join(", ") ? `${fromStreet} → ${toStreet}, ${toTown.join(", ")}` : `${origin} → ${destination}`;
}

const rateText = (list: Order[]) => {
  const rates = [...new Set(list.map((order) => Number(order.vatRate)))];
  return rates.length === 1 ? `${rates[0]!.toLocaleString("de-DE")} %` : "";
};

export async function renderBundleOverview(bundle: Bundle, list: Order[], issuedAt = new Date()): Promise<{ filename: string; data: Buffer }> {
  const company = await companyDetails();
  const sums = bundleSums(list);
  const first = sums.active[0] ?? list[0];
  const kit = await createKitDocument({ title: "Buchungsübersicht", number: bundle.reference, company, issuedAt });
  const issued = new Intl.DateTimeFormat("de-DE", { dateStyle: "medium", timeZone: "Europe/Berlin" }).format(issuedAt);
  const customerCompany = first ? await companyForOrder(first) : null;
  const cancelled = list.filter((order) => order.status === "cancelled");

  kit.letterhead();
  kit.addressBlock({
    recipient: [customerCompany ?? "", first?.contactName ?? "", ...(first?.originAddress ?? "").split(/,\s*/)].filter(Boolean),
    meta: [
      ["Buchungsnr.", bundle.reference],
      ["Datum", issued],
      ["Leistungen", cancelled.length ? `${sums.active.length} (+${cancelled.length} storniert)` : String(sums.active.length)],
    ],
  });
  const allDone = sums.active.length > 0 && sums.active.every((order) => order.status === "completed");
  kit.title("Buchungsübersicht", allDone ? "AUSGEFÜHRT" : sums.counted.length === sums.active.length && sums.active.length > 0 ? "BESTÄTIGT" : undefined);

  const greeting = first ? `Guten Tag ${greetingName(first.contactFirstName, first.contactName) ?? first.contactName},` : "Guten Tag,";
  kit.paragraph(greeting, { gap: 4 });
  kit.paragraph(
    `vielen Dank für Ihre Buchung. Hier sehen Sie alle ${sums.active.length} Leistungen im Überblick; jede hat zusätzlich ihre eigene Bestätigung erhalten. Die Anzahlung zahlen Sie nur einmal – für alle Leistungen gemeinsam.`,
    { gap: 16 },
  );

  kit.table(
    [
      { title: "Leistung", width: 0 },
      { title: "Auftrag", width: 84 },
      { title: "Termin", width: 108 },
      { title: "Betrag brutto", width: 78, align: "right" },
    ],
    [
      ...sums.active.map((order) => {
        const place = route(order.originAddress, order.destinationAddress);
        const when = [dayDe(order.scheduledDate), arrivalWindowDe(order.scheduledTime)].filter(Boolean).join(", ");
        return {
          cells: [SERVICE_DE[order.serviceType], order.reference, when || "nach Absprache", euroDe(order.totalGross)],
          detail: [place, order.status === "quoted" ? "Wird noch geprüft – nicht in der Anzahlung enthalten" : ""].filter(Boolean).join("\n"),
        };
      }),
      // A cancelled service stays visible, outside the sums, with its fee.
      ...cancelled.map((order) => {
        const fee = Number(order.cancellationFee) || 0;
        return {
          cells: [SERVICE_DE[order.serviceType], order.reference, "storniert", "—"],
          detail: [route(order.originAddress, order.destinationAddress), fee > 0 ? `Stornogebühr ${euroDe(fee)}, gesondert abgerechnet` : "kostenfrei storniert"].join("\n"),
        };
      }),
    ],
  );

  const rate = rateText(sums.active);
  kit.totals([
    { label: "Summe netto", value: euroDe(sums.net) },
    { label: `Umsatzsteuer${rate ? ` ${rate}` : ""}`, value: euroDe(sums.vat) },
    { label: "Gesamtpreis", value: euroDe(sums.gross), strong: true },
    // Red only while the deposit is still to pay; once in, it is a plain line.
    ...(sums.deposit > 0 && sums.depositDue > 0
      ? [{ label: "Anzahlung gesamt", value: euroDe(sums.deposit), strong: true, accent: true, hint: "einmalig für alle Leistungen" }]
      : sums.deposit > 0
        ? [{ label: "Anzahlung (bezahlt)", value: euroDe(sums.deposit) }]
        : []),
  ]);

  const preference = first ? paymentPreference(first) : null;
  const settled = allDone && sums.active.every((order) => (Number(order.paidAmount) || 0) >= (Number(order.totalGross) || 0));
  if (settled) {
    kit.callout("Vollständig bezahlt", "Alle Leistungen sind ausgeführt und vollständig bezahlt. Vielen Dank für Ihr Vertrauen!");
  } else if (sums.deposit > 0 && sums.depositDue <= 0) {
    kit.callout("Anzahlung erhalten", `Die Anzahlung von ${euroDe(sums.deposit)} ist vollständig bei uns eingegangen. Vielen Dank! Die Restbeträge stellen wir je Leistung nach der Ausführung in Rechnung.`);
  } else if (sums.depositDue > 0 && preference === "online") {
    kit.callout("Online-Zahlung", `Sie haben die Online-Zahlung gewählt. Die Anzahlung von ${euroDe(sums.depositDue)} können Sie jederzeit in Ihrem Kundenkonto bezahlen. Die Restbeträge stellen wir je Leistung nach der Ausführung in Rechnung.`);
  } else if (sums.depositDue > 0 && preference === "cash") {
    kit.callout("Barzahlung", `Sie haben Barzahlung gewählt. Die Anzahlung von ${euroDe(sums.depositDue)} begleichen Sie am ersten Termin. Die Restbeträge stellen wir je Leistung nach der Ausführung in Rechnung.`);
  } else if (sums.depositDue > 0) {
    await kit.payment({
      title: "Anzahlung – eine Überweisung für alle Leistungen",
      intro: "Die Restbeträge stellen wir je Leistung nach der Ausführung in Rechnung.",
      amount: sums.depositDue,
      reference: bundle.reference,
      fallback: "Die Bankverbindung teilen wir Ihnen gesondert mit.",
    });
  }

  const contact = [company.phone ? `telefonisch unter ${company.phone}` : "", company.email ? `per E-Mail an ${company.email}` : ""].filter(Boolean).join(" oder ");
  kit.closing(`Bei Fragen erreichen Sie uns ${contact || "jederzeit über Ihr Kundenkonto"}.`, `Ihr Team von ${company.name}`);

  return { filename: `Buchungsuebersicht-${bundle.reference}.pdf`, data: await kit.end() };
}

/** Sends the overview once; safe to call twice and from the worker. */
export async function deliverBundle(id: string): Promise<boolean> {
  const now = new Date();
  // Not while the office still has a service of it to confirm.
  const [waiting] = await db
    .select({ id: orders.id })
    .from(orders)
    .where(and(eq(orders.bundleId, id), eq(orders.status, "quoted")))
    .limit(1);
  if (waiting) return false;
  const [claimed] = await db
    .update(orderBundles)
    .set({ sendAfter: new Date(now.getTime() + RETRY_DELAY) })
    .where(and(eq(orderBundles.id, id), isNull(orderBundles.sentAt), or(isNull(orderBundles.sendAfter), lte(orderBundles.sendAfter, now))))
    .returning();
  if (!claimed) return false;

  try {
    const list = await bundleOrders(claimed.id);
    const sums = bundleSums(list);
    // Nothing (left) to sum up: no email, and the worker stops asking.
    if (sums.active.length === 0) {
      await db.update(orderBundles).set({ sentAt: now }).where(eq(orderBundles.id, claimed.id));
      return false;
    }
    const first = sums.active[0]!;
    const locale = toLocale(first.locale);
    const file = await renderBundleOverview(claimed, list, now);
    const bank = sums.depositDue > 0 ? await bankDetailsFor({ answers: first.answers, notes: first.notes, reference: claimed.reference }, locale) : null;
    const name = greetingName(first.contactFirstName, first.contactName);
    const preference = paymentPreference(first);

    const sent = await mailer.trySend({
      template: "booking-summary",
      to: first.contactEmail,
      locale,
      attachments: [{ filename: file.filename, content: file.data, contentType: "application/pdf" }],
      payload: {
        reference: claimed.reference,
        ...(name ? { name } : {}),
        services: sums.active.map((order) => ({
          service: order.serviceType,
          reference: order.reference,
          ...(order.scheduledDate ? { date: order.scheduledDate } : {}),
          ...(order.scheduledTime ? { time: order.scheduledTime } : {}),
          totalGross: order.totalGross,
          ...(order.status === "quoted" ? { pending: true } : {}),
        })),
        totalGross: sums.gross.toFixed(2),
        depositAmount: sums.deposit.toFixed(2),
        ...(sums.paid > 0 ? { paidAmount: Math.min(sums.paid, sums.deposit).toFixed(2) } : {}),
        ...(bank ? { bank } : {}),
        ...(preference === "online" || preference === "cash" ? { payment: preference } : {}),
        url: `${env.WEB_ORIGIN}/${locale}/konto/auftraege`,
      },
    });
    if (!sent) {
      logger.warn({ bundle: claimed.reference }, "Booking overview email was not sent; retrying later");
      return false;
    }
    await db.update(orderBundles).set({ sentAt: new Date(), filename: file.filename, data: file.data }).where(eq(orderBundles.id, claimed.id));
    return true;
  } catch (err) {
    logger.error({ err, bundle: claimed.reference }, "Booking overview could not be sent");
    return false;
  }
}

/** The worker: overviews the planner asked for and never got, or never asked for. */
export async function retryBundles(now: Date): Promise<void> {
  const abandoned = new Date(now.getTime() - ABANDONED_AFTER);
  const due = await db
    .select({ id: orderBundles.id })
    .from(orderBundles)
    .where(and(
      isNull(orderBundles.sentAt),
      or(lte(orderBundles.sendAfter, now), and(isNull(orderBundles.sendAfter), lte(orderBundles.createdAt, abandoned))),
      // Only once the office has decided every service of it.
      sql`not exists (select 1 from ${orders} where ${orders.bundleId} = ${orderBundles.id} and ${orders.status} = 'quoted')`,
    ))
    .orderBy(asc(orderBundles.createdAt))
    .limit(25);
  for (const { id } of due) await deliverBundle(id);
}

/**
 * The overview PDF as things stand now, like every order PDF: a service
 * cancelled since, a changed price or a paid deposit shows as it is on the
 * order pages. (The copy as first emailed stays in that email.)
 */
export async function bundleOverviewFile(bundle: Bundle): Promise<{ filename: string; data: Buffer }> {
  return renderBundleOverview(bundle, await bundleOrders(bundle.id));
}

/** For the order pages: the other services of the same booking, and the sums. */
export async function bundleSummaryFor(bundleId: string | null) {
  if (!bundleId) return null;
  const bundle = await getBundle(bundleId);
  if (!bundle) return null;
  const list = await bundleOrders(bundleId);
  const sums = bundleSums(list);
  return {
    id: bundle.id,
    reference: bundle.reference,
    sentAt: bundle.sentAt,
    orders: list.map((order) => ({
      id: order.id,
      reference: order.reference,
      serviceType: order.serviceType,
      status: order.status,
      scheduledDate: order.scheduledDate,
      totalGross: order.totalGross,
      depositAmount: order.depositAmount,
      paidAmount: order.paidAmount,
    })),
    totalGross: sums.gross.toFixed(2),
    depositAmount: sums.deposit.toFixed(2),
    depositDue: sums.depositDue.toFixed(2),
    paidAmount: sums.paid.toFixed(2),
  };
}

export async function ordersOfBundles(ids: string[]): Promise<Order[]> {
  if (!ids.length) return [];
  return db.select().from(orders).where(inArray(orders.bundleId, ids));
}
