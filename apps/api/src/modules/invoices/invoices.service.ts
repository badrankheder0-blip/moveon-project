import { formatCurrency, SERVICE_LABELS } from "@mon/core";
import { env } from "@mon/config";
import { db, schema } from "@mon/db";
import { companyForOrder } from "../orders/company.js";
import type { InvoiceDetails, InvoiceLine, InvoiceParty, OrderBilling } from "@mon/db/schema";
import { and, asc, eq, inArray, ne, sql } from "drizzle-orm";

import { AppError } from "../../lib/errors.js";
import { recordAudit, type AuditActor } from "../audit/audit.service.js";
import { loadCompany } from "./invoice-company.js";
import { sendPaymentReceiptMail } from "../orders/order-mail.js";

const { invoices, documentCounters, orders, payments, salesQuotes, salesQuoteFiles, services, users } = schema;

/**
 * Issuing invoices and reading them back.
 *
 * An invoice is a snapshot: the lines, the totals, the customer and the seller
 * are copied from the order and the settings when it is issued, and never
 * follow later edits to either. The number comes from `document_counters`
 * inside the same transaction as the insert, so it is per year and gap-free:
 * a rollback takes its number back with it, and two people pressing "Create"
 * at once wait for each other on the counter row.
 */

export type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
export type InvoiceRow = typeof invoices.$inferSelect;
type OrderRow = typeof orders.$inferSelect;

/** What the screens show: "overdue" is a sent invoice past its due date. */
export type InvoiceState = "draft" | "sent" | "overdue" | "paid" | "cancelled";

/** The extra facts kept with the customer snapshot, beside `InvoiceParty`. */
export interface CustomerSnapshot extends InvoiceParty {
  phone?: string;
  /** The order's reference, as the invoice prints it under "Auftrag". */
  reference?: string;
  /** The service days, ISO dates, for "Leistungsdatum". */
  serviceDates?: string[];
  serviceType?: string;
}

/** "2026-10-25" in the business's own time zone: due dates are calendar days there. */
export function businessToday(): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: env.BUSINESS_TIMEZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

export function addDays(isoDay: string, days: number): string {
  const date = new Date(`${isoDay}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

export function stateOf(row: Pick<InvoiceRow, "status" | "dueDate">, today = businessToday()): InvoiceState {
  if (row.status === "paid" || row.status === "cancelled" || row.status === "draft") return row.status;
  return row.dueDate < today ? "overdue" : "sent";
}

/** What is still owed on an invoice, given what was paid on its order. */
export function outstandingOn(row: Pick<InvoiceRow, "status" | "totalGross">, orderPaid: string | null): string {
  if (row.status === "paid" || row.status === "cancelled") return "0.00";
  const totalC = cents(row.totalGross);
  const paidC = Math.min(Math.max(cents(orderPaid ?? "0"), 0), totalC);
  return ((totalC - paidC) / 100).toFixed(2);
}

/** The row as the API returns it. */
export function present(
  row: InvoiceRow,
  extra: { orderReference?: string | null; orderStatus?: string | null; orderPaid?: string | null } = {},
  today = businessToday(),
) {
  return {
    // What the customer still owes on it: the total, less what has been paid
    // on the order toward it. A part-paid invoice is not owed in full.
    ...(extra.orderPaid !== undefined ? { outstanding: outstandingOn(row, extra.orderPaid) } : {}),
    id: row.id,
    number: row.number,
    orderId: row.orderId,
    orderReference: extra.orderReference ?? (row.customer as CustomerSnapshot).reference ?? null,
    orderStatus: extra.orderStatus ?? null,
    status: stateOf(row, today),
    // Drafted by the system on completion (not by a person): such a draft follows price changes.
    automatic: row.createdBy === null,
    issueDate: row.issueDate,
    dueDate: row.dueDate,
    lines: row.lines,
    netAmount: row.netAmount,
    vatRate: row.vatRate,
    vatAmount: row.vatAmount,
    totalGross: row.totalGross,
    customer: row.customer as CustomerSnapshot,
    seller: row.seller,
    sentAt: row.sentAt,
    paidAt: row.paidAt,
    remindersSent: row.remindersSent,
    lastReminderAt: row.lastReminderAt,
    dunning: row.dunning,
    quoteId: row.quoteId,
    details: row.details,
    createdAt: row.createdAt,
  };
}

export type PresentedInvoice = ReturnType<typeof present>;

// ── Lines ─────────────────────────────────────────────────────────────────

const cents = (value: string | number | null | undefined) => Math.round((Number(value) || 0) * 100);

const SERVICE_DE: Record<string, string> = Object.fromEntries(Object.entries(SERVICE_LABELS).map(([key, words]) => [key, words.de]));

/**
 * German wording for the price lines, keyed as the pricing engine keys them
 * (both rate cards: the net v1 lines of older orders and the gross v2 ones).
 * The detail in brackets is what §14 UStG calls the quantity and kind of the
 * service. The API cannot read the web app's catalogue, so the words live here.
 */
const LINE_DE: Record<string, [label: string, detail?: string]> = {
  // A line the office adds by hand without naming it.
  "line.custom": ["Zusatzleistung"],
  "line.base_rate": ["Grundpreis {service}"],
  "line.area": ["Fläche", "{sqm} m²"],
  "line.selected_items": ["Möbel und Gegenstände", "{count} Positionen"],
  "line.disposal_item": ["Entsorgung · {name}", "{count} Stück"],
  "line.disposal_largeFurniture": ["Entrümpelung · große Möbel (pauschal)", "{count} × {rate} €"],
  "line.disposal_smallFurniture": ["Entrümpelung · kleine Möbel (pauschal)", "{count} × {rate} €"],
  "line.disposal_largeElectronics": ["Entrümpelung · Großgeräte & Elektronik (pauschal)", "{count} × {rate} €"],
  "line.disposal_smallElectronics": ["Entrümpelung · Kleinelektronik (pauschal)", "{count} × {rate} €"],
  "line.zone_surcharge": ["Anfahrtszuschlag {zone}"],
  "line.travel": ["Fahrstrecke", "{km} km"],
  "line.travel_long_distance": ["Zuschlag Fernumzug", "{km} km"],
  "line.floor_surcharge": ["Etagenzuschlag", "{floors} {floorWord} ohne Aufzug"],
  "line.packing_service": ["Verpackungsservice"],
  "line.parking_zone": ["Halteverbotszone"],
  "line.transport_insurance": ["Transportversicherung", "{percent} % des Leistungswerts"],
  "line.crew_of_three": ["3. Mitarbeiter"],
  "line.second_van": ["2. Transporter"],
  "line.saturday_surcharge": ["Samstagszuschlag", "{percent} %"],
  "line.business_discount": ["Gewerberabatt", "{percent} %"],
  "line.discount_code": ["Rabatt", "Code {code}"],
  "line.minimum_order_value": ["Aufschlag auf den Mindestauftragswert"],
  "line.assembly": ["Möbelmontage"],
  "line.disassembly": ["Möbeldemontage"],
  "line.stairs_from": ["Treppen, alte Wohnung (ohne Aufzug)", "{floors} {floorWord} × {rate} €"],
  "line.stairs_to": ["Treppen, neue Wohnung (ohne Aufzug)", "{floors} {floorWord} × {rate} €"],
  "line.volume": ["Transport des Inventars", "{m3} m³ × {rate} €"],
  "line.volume_estimated": ["Transport (nach Fläche geschätzt)", "{m3} m³ × {rate} €"],
  "line.crew": ["Umzugsteam", "{movers} Träger × {hours} Std. × {rate} €"],
  "line.dismantling": ["Möbelabbau", "{count} Stück × {rate} €"],
  "line.reassembly": ["Möbelaufbau", "{count} Stück × {rate} €"],
  "line.assembly_both": ["Möbelab- und -aufbau", "{count} Stück × {rate} €"],
  "line.packing": ["Packservice", "{m3} m³ × {rate} €"],
  "line.insurance": ["Transportversicherung", "pauschal"],
  // Today's single key for every special item; the item's name travels with it.
  "line.special": ["Sonderhandling {name}", "{count} × {rate} €"],
  "line.special_piano": ["Sonderhandling Klavier", "{count} × {rate} €"],
  "line.special_safe": ["Sonderhandling Tresor", "{count} × {rate} €"],
  "line.special_aquarium": ["Sonderhandling Aquarium", "{count} × {rate} €"],
  "line.special_gym": ["Sonderhandling Fitnessgeräte", "{count} × {rate} €"],
  "line.special_heavy": ["Sonderhandling schwere Teile", "{count} × {rate} €"],
  "line.special_artwork": ["Sonderhandling Kunst und Spiegel", "{count} × {rate} €"],
  "line.saturday": ["Samstagszuschlag", "pauschal"],
  "line.holiday_surcharge": ["Feiertagszuschlag", "pauschal"],
  "line.cleaning_area": ["Umzugsreinigung", "{sqm} m² × {rate} €"],
  "line.windows_small": ["Fensterreinigung, kleine Fenster", "{count} × {rate} €"],
  "line.windows_single": ["Fensterreinigung, Fenster einflügelig", "{count} × {rate} €"],
  "line.windows_standard": ["Fensterreinigung, Fenster zweiflügelig", "{count} × {rate} €"],
  "line.windows_triple": ["Fensterreinigung, Fenster dreiflügelig", "{count} × {rate} €"],
  "line.windows_muntin": ["Fensterreinigung, Sprossenfenster", "{count} × {rate} €"],
  "line.windows_floor": ["Fensterreinigung, bodentiefe Fenster", "{count} × {rate} €"],
  "line.windows_patio": ["Fensterreinigung, Balkon- und Terrassentüren", "{count} × {rate} €"],
  "line.windows_glassDoor": ["Fensterreinigung, Türen mit Glas", "{count} × {rate} €"],
  "line.windows_large": ["Fensterreinigung, Glasfronten", "{count} × {rate} €"],
  "line.windows_roof": ["Fensterreinigung, Dachfenster", "{count} × {rate} €"],
  "line.windows_special": ["Fensterreinigung, Sonderformen", "{count} × {rate} €"],
  "line.windows_shop": ["Fensterreinigung, Schaufenster", "{count} × {rate} €"],
  "line.windows_conservatory": ["Fensterreinigung, Wintergarten und Glasdach", "{count} × {rate} €"],
};

/** "1.20" → "1,20", "42.4" → "42,4": German decimals inside a line's wording. */
function germanNumber(value: string | number, money: boolean): string {
  const n = Number(value);
  if (!Number.isFinite(n)) return String(value);
  return money
    ? n.toLocaleString("de-DE", { minimumFractionDigits: 2, maximumFractionDigits: 2 })
    : n.toLocaleString("de-DE", { maximumFractionDigits: 2 });
}

function fillGerman(template: string, raw: Record<string, string | number>): string | null {
  // "1 Etage", "2 Etagen".
  const params = "floors" in raw ? { ...raw, floorWord: Number(raw.floors) === 1 ? "Etage" : "Etagen" } : raw;
  let missing = false;
  const text = template.replace(/\{(\w+)\}/g, (_match, name: string) => {
    const value = params[name];
    if (value === undefined || value === "") {
      missing = true;
      return "";
    }
    if (name === "service") return SERVICE_DE[String(value)] ?? String(value);
    if (name === "floorWord") return String(value);
    if (name === "code" || name === "name") return String(value);
    return germanNumber(value, name === "rate");
  });
  return missing ? null : text;
}

interface LooseLine {
  key: string;
  amount: string;
  params?: Record<string, string | number>;
  /** A line the office typed in by hand carries its own wording. */
  label?: string;
}

/** A line as a document's table shows it: what it is, and how it adds up ("2 × 10,00 €"). */
/** "2 × 12,00 € netto" / "12,00 € netto" for a line carrying qty and unitNet; else null. */
function offerRate(params: Record<string, unknown>): string | null {
  const qty = Number(params.qty);
  const unitNet = Number(params.unitNet);
  if (params.qty === undefined || params.unitNet === undefined || !Number.isFinite(qty) || !Number.isFinite(unitNet)) return null;
  return `${qty === 1 ? "" : `${qty.toLocaleString("de-DE")} × `}${formatCurrency(unitNet, "de")} netto`;
}

export function lineParts(line: LooseLine): { label: string; detail: string | null } {
  const params = line.params ?? {};
  const own = line.label ?? (typeof params.label === "string" ? params.label : undefined);
  // A line from an accepted offer says how it adds up ("2 × 12,00 € netto"),
  // from its quantity and net unit price, as the customer page and the dashboard do.
  if (own) return { label: own, detail: offerRate(params) };
  const words = LINE_DE[line.key];
  if (!words) return { label: line.key.replace(/^line\./, "").replace(/_/g, " "), detail: null };
  const label = fillGerman(words[0], params) ?? words[0].replace(/\s*\{\w+\}/g, "");
  const detail = words[1] ? fillGerman(words[1], params) : null;
  return { label, detail };
}

export function lineLabel(line: LooseLine, { showUnitRate = true } = {}): string {
  const params = line.params ?? {};
  const own = line.label ?? (typeof params.label === "string" ? params.label : undefined);
  if (own) return own;

  const words = LINE_DE[line.key];
  if (!words) return line.key.replace(/^line\./, "").replace(/_/g, " ");

  const label = fillGerman(words[0], params) ?? words[0].replace(/\s*\{\w+\}/g, "");
  const template = showUnitRate ? words[1] : words[1]?.replace(" × {rate} €", "");
  const detail = template ? fillGerman(template, params) : null;
  return detail ? `${label} (${detail})` : label;
}

/**
 * The order's lines as gross amounts that add up to the invoice total.
 *
 * Orders priced on the first rate card carry net lines (VAT added at the end);
 * the current rate card's lines are gross already. Which one an order has is
 * read off the sums rather than the pricing version, so a hand-edited order is
 * judged by what it actually adds up to. Lines that match neither are replaced
 * by one line for the whole order, because the order's total is the one
 * figure that is authoritative. Rounding drift lands on the largest line.
 */
export function snapshotLines(order: Pick<OrderRow, "priceBreakdown" | "totalGross" | "netAmount" | "vatRate" | "serviceType" | "reference">): InvoiceLine[] {
  const raw = (order.priceBreakdown?.lines ?? []) as LooseLine[];
  const grossC = cents(order.totalGross);
  const netC = cents(order.netAmount);
  const factor = 1 + (Number(order.vatRate) || 0) / 100;
  const sum = raw.reduce((n, line) => n + cents(line.amount), 0);

  // An automatic draft keeps an accepted quote's quantities and net unit prices.
  // Gross cents remain authoritative, including any rounding adjustment.
  const pricedLine = (line: LooseLine, c: number) => {
    const qty = Number(line.params?.qty);
    const unitNet = Number(line.params?.unitNet);
    const quoted = line.key === "line.custom" && Number.isFinite(qty) && qty > 0 && Number.isFinite(unitNet);
    return { label: lineLabel(line), c, ...(quoted ? { qty, unitNet } : {}) };
  };
  let lines: (Omit<InvoiceLine, "amount"> & { c: number })[];

  if (raw.length > 0 && Math.abs(sum - grossC) <= 2) {
    lines = raw.map((line) => pricedLine(line, cents(line.amount)));
  } else if (raw.length > 0 && Math.abs(sum - netC) <= 2 && netC !== grossC) {
    lines = raw.map((line) => pricedLine(line, Math.round(cents(line.amount) * factor)));
  } else {
    lines = [{ label: `${SERVICE_DE[order.serviceType] ?? "Leistung"} laut Auftrag ${order.reference}`, c: grossC }];
  }

  lines = lines.filter((line) => line.c !== 0);
  if (lines.length === 0) lines = [{ label: `${SERVICE_DE[order.serviceType] ?? "Leistung"} laut Auftrag ${order.reference}`, c: grossC }];

  const drift = grossC - lines.reduce((n, line) => n + line.c, 0);
  if (drift !== 0) {
    const largest = lines.reduce((best, line) => (line.c > best.c ? line : best), lines[0]!);
    largest.c += drift;
  }

  return lines.map(({ c, ...line }) => ({ ...line, amount: c / 100 }));
}

// ── Issuing ───────────────────────────────────────────────────────────────

export interface ActorContext {
  actor: AuditActor;
  ipAddress?: string | undefined;
  requestId?: string | undefined;
  /** Set when the action runs because the owner approved it: the request, and who approved. */
  approvalId?: string | undefined;
  approvedBy?: string | undefined;
}

/** Takes the next number for the year, inside the caller's transaction. */
async function nextNumber(tx: Tx, year: number, kind: "invoice" | "storno" = "invoice"): Promise<string> {
  const [counter] = await tx
    .insert(documentCounters)
    .values({ kind, year, last: 1 })
    .onConflictDoUpdate({
      target: [documentCounters.kind, documentCounters.year],
      set: { last: sql`${documentCounters.last} + 1` },
    })
    .returning({ last: documentCounters.last });

  return `${kind === "storno" ? "ST" : "RE"}-${year}-${String(counter!.last).padStart(4, "0")}`;
}

export type CancellationRow = typeof schema.invoiceCancellations.$inferSelect;

const negate = (value: string | number) => {
  const cents = Math.round(Number(value) * 100);
  return (cents === 0 ? 0 : -cents / 100).toFixed(2);
};

/**
 * Issues the cancellation invoice (Stornorechnung) for an invoice that was
 * sent: its own number, today's date, the same lines and amounts negated, and
 * a note of the invoice it reverses — which itself stays exactly as it was
 * issued (GoBD). Recorded on the original's details so every screen that
 * shows the invoice can show what cancelled it.
 */
async function issueCancellation(tx: Tx, invoice: InvoiceRow, userId: string, reason: string | null): Promise<CancellationRow> {
  const issueDate = businessToday();
  const number = await nextNumber(tx, Number(issueDate.slice(0, 4)), "storno");
  const [row] = await tx
    .insert(schema.invoiceCancellations)
    .values({
      number,
      invoiceId: invoice.id,
      orderId: invoice.orderId,
      issueDate,
      reason,
      lines: invoice.lines.map((line) => ({
        ...line,
        amount: Number(negate(line.amount)),
        ...(typeof line.qty === "number" ? { qty: -line.qty } : {}),
      })),
      netAmount: negate(invoice.netAmount),
      vatRate: invoice.vatRate,
      vatAmount: negate(invoice.vatAmount),
      totalGross: negate(invoice.totalGross),
      customer: invoice.customer,
      seller: invoice.seller,
      createdBy: userId,
    })
    .returning();
  await tx
    .update(invoices)
    .set({ details: { ...(invoice.details ?? {}), cancellation: { id: row!.id, number, issueDate } } })
    .where(eq(invoices.id, invoice.id));
  return row!;
}

/**
 * The cancellation invoice in the shape of an invoice, so the PDF, the email
 * and the accountant's export handle it with the code that handles invoices.
 */
export function cancellationAsInvoice(cancellation: CancellationRow, original: Pick<InvoiceRow, "number" | "details">): InvoiceRow {
  return {
    id: cancellation.id,
    number: cancellation.number,
    orderId: cancellation.orderId,
    status: "sent",
    issueDate: cancellation.issueDate,
    dueDate: cancellation.issueDate,
    lines: cancellation.lines,
    netAmount: cancellation.netAmount,
    vatRate: cancellation.vatRate,
    vatAmount: cancellation.vatAmount,
    totalGross: cancellation.totalGross,
    customer: cancellation.customer,
    seller: cancellation.seller,
    sentAt: cancellation.sentAt,
    paidAt: null,
    remindersSent: 0,
    lastReminderAt: null,
    dunning: [],
    quoteId: null,
    details: (() => {
      const { cancellation: _own, ...rest } = original.details ?? {};
      return { ...rest, cancels: original.number, ...(cancellation.reason ? { cancelReason: cancellation.reason } : {}) };
    })(),
    createdBy: cancellation.createdBy,
    createdAt: cancellation.createdAt,
    updatedAt: cancellation.createdAt,
  };
}

/**
 * The orders that may be invoiced: work that is done, or work the customer
 * has already paid something for. A booking that is only confirmed — nothing
 * done, nothing received — is not billed yet.
 */
export const invoiceableOrder = sql`(
  ${orders.status} = 'completed'
  or (${orders.status} = 'confirmed' and exists (
    select 1 from ${payments} where ${payments.orderId} = ${orders.id} and ${payments.kind} <> 'refund' and ${payments.amount} > 0
  ))
  or (${orders.status} = 'cancelled' and coalesce(${orders.cancellationFee}, 0) > 0)
)`;

/** What an order bills: its price, or for a cancelled one only its cancellation fee. */
export const billedAmount = sql<string>`case when ${orders.status} = 'cancelled' then coalesce(${orders.cancellationFee}, 0) else ${orders.totalGross} end`;

/**
 * The order as an invoice sees it. A cancelled order with a fee is billed for
 * the fee alone, as one line; the cancelled work is not. Before, a cancelled
 * order could not be invoiced at all, so the fee was recorded and never asked for.
 */
export function billedOrder<T extends Pick<OrderRow, "status" | "cancellationFee" | "totalGross" | "netAmount" | "vatRate" | "priceBreakdown" | "reference">>(order: T): T {
  if (order.status !== "cancelled") return order;
  const feeC = cents(order.cancellationFee ?? "0");
  const factor = 1 + (Number(order.vatRate) || 0) / 100;
  return {
    ...order,
    totalGross: (feeC / 100).toFixed(2),
    netAmount: (Math.round(feeC / factor) / 100).toFixed(2),
    priceBreakdown: {
      ...(order.priceBreakdown ?? {}),
      lines: [{ key: "line.custom", amount: (feeC / 100).toFixed(2), params: { label: `Stornogebühr für Auftrag ${order.reference}` } }],
    } as T["priceBreakdown"],
  };
}

/** Refuses an order that may not be invoiced yet, with the reason the office reads. */
export async function assertInvoiceable(runner: Pick<Tx, "select">, order: { id: string; status: string }): Promise<void> {
  if (order.status === "cancelled") {
    const [fee] = await runner.select({ fee: orders.cancellationFee }).from(orders).where(eq(orders.id, order.id)).limit(1);
    if (!(Number.parseFloat(fee?.fee ?? "0") > 0)) {
      throw AppError.unprocessable("A cancelled order without a cancellation fee cannot be invoiced.");
    }
    return;
  }
  const [billable] = await runner.select({ id: orders.id }).from(orders).where(and(eq(orders.id, order.id), invoiceableOrder)).limit(1);
  if (!billable) {
    throw AppError.unprocessable(
      "This order cannot be invoiced yet: the work is not completed and no payment has been recorded.",
      { reason: "ORDER_NOT_INVOICEABLE" },
    );
  }
}

/** The customer's own address from their profile, as one line; null when they gave none. */
function profileAddressLine(address: { street?: string; houseNumber?: string; zip?: string; city?: string } | null | undefined): string | null {
  if (!address) return null;
  const street = [address.street, address.houseNumber].map((part) => part?.trim()).filter(Boolean).join(" ");
  const town = [address.zip, address.city].map((part) => part?.trim()).filter(Boolean).join(" ");
  const line = [street, town].filter(Boolean).join(", ");
  return line || null;
}

/**
 * Where the invoice is addressed: the billing address the customer gave when
 * booking (theirs, or the person who pays), else the address in their
 * profile. The addresses of the job (from, to, place of work) are never the
 * billing address: a move's destination is not where the customer lives yet.
 * With neither it stays empty: the invoice form asks the office for it, and
 * the invoice cannot be sent without it.
 */
async function billingAddressOf(runner: Pick<Tx, "select">, order: { userId: string; billing?: OrderBilling | null }): Promise<string> {
  const given = order.billing?.address?.trim();
  if (given) return given;
  const [customer] = await runner.select({ profileAddress: users.profileAddress }).from(users).where(eq(users.id, order.userId)).limit(1);
  return profileAddressLine(customer?.profileAddress) ?? "";
}

/** An alternate payer receives the invoice. Never mix the booker's contact details into that party. */
export function invoiceRecipient(order: { contactName: string; contactEmail: string; contactPhone?: string; billing?: OrderBilling | null }) {
  const payer = order.billing;
  if (payer?.payer === "other") {
    return { name: payer.name.trim(), email: payer.email?.trim() ?? "", phone: payer.phone?.trim() ?? "" };
  }
  return { name: order.contactName, email: order.contactEmail, phone: order.contactPhone ?? "" };
}

/**
 * Issues the invoice for an order, in its own transaction or — when the
 * owner approves an employee's request — inside the approval's.
 */
export interface InvoiceDraftLine {
  label: string;
  detail?: string | undefined;
  qty: number;
  unit?: string | undefined;
  unitNet: number;
}

export interface InvoiceDraft {
  customer: {
    name: string;
    company?: string | undefined;
    email?: string | undefined;
    phone?: string | undefined;
    address?: string | undefined;
    vatId?: string | undefined;
  };
  details: { [K in keyof InvoiceDetails]?: InvoiceDetails[K] | undefined };
  lines: InvoiceDraftLine[];
  vatRate: number;
  dueDate?: string | undefined;
  quoteId?: string | null | undefined;
}

/**
 * Gross lines turned into net ones are rounded each on its own, so their sum
 * can miss the order by a cent: an order of 625,06 € came out as an invoice
 * of 625,05 €. Moves the difference onto the largest line, so the draft's
 * net plus VAT (as draftTotals counts it) is exactly the order's total.
 * Some totals no net sum reaches at a given rate (at 19 % the gross moves in
 * steps of 1,19 cents); then the invoice lands one cent below the order,
 * never above it, and the payment still settles (settleInvoice asks the
 * smaller of the two).
 */
export function netLinesMatching(lines: InvoiceDraftLine[], targetGrossC: number, vatRate: number): InvoiceDraftLine[] {
  if (lines.length === 0 || !lines.every((line) => line.qty === 1)) return lines;
  const grossOf = (netC: number) => netC + Math.round((netC * vatRate) / 100);
  const netC = lines.reduce((sum, line) => sum + Math.round(line.unitNet * 100), 0);
  if (grossOf(netC) === targetGrossC) return lines;
  const guess = Math.round(targetGrossC / (1 + vatRate / 100));
  const near = [guess - 2, guess - 1, guess, guess + 1, guess + 2];
  const wanted = near.find((candidate) => grossOf(candidate) === targetGrossC) ?? near.filter((candidate) => grossOf(candidate) < targetGrossC).pop();
  if (wanted === undefined) return lines;
  const largest = lines.reduce((best, line, index) => (Math.abs(line.unitNet) > Math.abs(lines[best]!.unitNet) ? index : best), 0);
  return lines.map((line, index) => (index === largest ? { ...line, unitNet: (Math.round(line.unitNet * 100) + wanted - netC) / 100 } : line));
}

/**
 * A draft taken over from the order unchanged is the order: each line keeps
 * the gross amount the customer saw on the order (15,00 €, not the 15,01 €
 * that net-to-gross rounding of 12,61 € gives), and the totals are the
 * order's. Any line the office edited makes it a draft of its own.
 */
export function keepOrderAmounts(
  totals: ReturnType<typeof draftTotals>,
  order: Pick<OrderRow, "priceBreakdown" | "totalGross" | "netAmount" | "vatRate" | "serviceType" | "reference">,
): ReturnType<typeof draftTotals> {
  const ordered = snapshotLines(order);
  if (ordered.length !== totals.lines.length) return totals;
  const same = ordered.every((line, index) => {
    const mine = totals.lines[index]!;
    // Net-to-gross rounding moves a line by a cent or two; the line that took the
    // whole difference (netLinesMatching) by a few more. An edited price moves more.
    // A renamed line still bills the same amount: the label is not compared,
    // or a reworded line made the invoice a cent off its order (1,062.42 € for
    // a 1,062.41 € order).
    return (mine.qty ?? 1) === 1 && Math.abs(Math.round(mine.amount * 100) - Math.round(line.amount * 100)) <= 5;
  });
  if (!same) return totals;
  const grossC = cents(order.totalGross);
  if (Math.abs(grossC - totals.grossC) > 2) return totals;
  const netC = cents(order.netAmount);
  return {
    lines: totals.lines.map((line, index) => ({ ...line, amount: ordered[index]!.amount })),
    netC,
    vatC: grossC - netC,
    grossC,
  };
}

export function draftTotals(draft: Pick<InvoiceDraft, "lines" | "vatRate">) {
  const factor = 1 + draft.vatRate / 100;
  const priced = draft.lines.map((line) => {
    const netC = Math.round(line.qty * line.unitNet * 100);
    return { line, netC, grossC: Math.round(netC * factor) };
  });
  const netC = priced.reduce((sum, row) => sum + row.netC, 0);
  const vatC = Math.round((netC * draft.vatRate) / 100);
  const grossC = netC + vatC;
  const drift = grossC - priced.reduce((sum, row) => sum + row.grossC, 0);
  if (drift !== 0 && priced.length > 0) {
    const largest = priced.reduce((best, row) => (Math.abs(row.grossC) > Math.abs(best.grossC) ? row : best), priced[0]!);
    largest.grossC += drift;
  }
  const lines: InvoiceLine[] = priced.map(({ line, grossC: amount }) => ({
    label: line.label.trim() || "—",
    amount: amount / 100,
    ...(line.detail?.trim() ? { detail: line.detail.trim() } : {}),
    qty: line.qty,
    ...(line.unit?.trim() ? { unit: line.unit.trim() } : {}),
    unitNet: line.unitNet,
  }));
  return { lines, netC, vatC, grossC };
}

const trimmed = (value: string | undefined) => {
  const text = value?.trim();
  return text ? text : undefined;
};

function cleanDetails(details: InvoiceDraft["details"]): InvoiceDetails {
  const out: InvoiceDetails = {};
  if (details.customerType) out.customerType = details.customerType;
  const services = (details.services ?? []).map((name) => name.trim()).filter(Boolean);
  if (services.length) out.services = services;
  for (const key of ["serviceFrom", "serviceTo", "fromAddress", "toAddress", "description", "notes"] as const) {
    const value = trimmed(details[key]);
    if (value) out[key] = value;
  }
  return out;
}

async function serviceNamesDe(executor: Tx | typeof db): Promise<Map<string, string>> {
  const rows = await executor.select({ key: services.key, name: services.name }).from(services);
  return new Map(rows.map((row) => [row.key, row.name.de || row.name.en || row.key]));
}

export async function quoteOfOrder(executor: Tx | typeof db, orderId: string) {
  const [quote] = await executor
    .select({ id: salesQuotes.id, number: salesQuotes.number, lines: salesQuotes.lines, service: salesQuotes.service, vatRate: salesQuotes.vatRate, customerType: salesQuotes.customerType, booking: salesQuotes.booking, company: salesQuotes.company })
    .from(salesQuotes)
    .where(eq(salesQuotes.orderId, orderId))
    .orderBy(asc(salesQuotes.createdAt))
    .limit(1);
  return quote ?? null;
}

const bookingAddress = (booking: Record<string, unknown> | null, key: string): string | undefined => {
  const addresses = booking?.addresses;
  if (!addresses || typeof addresses !== "object") return undefined;
  const entry = (addresses as Record<string, unknown>)[key];
  if (!entry || typeof entry !== "object") return undefined;
  const text = (entry as { text?: unknown }).text;
  return typeof text === "string" && text.trim() ? text.trim() : undefined;
};

export async function prefillInvoice(orderId: string) {
  const [row] = await db.select().from(orders).where(eq(orders.id, orderId)).limit(1);
  if (!row) throw AppError.notFound("Order");
  const order = billedOrder(row);
  const company = await loadCompany();
  const names = await serviceNamesDe(db);
  // A cancellation fee is billed alone, never the quote it came from.
  const quote = row.status === "cancelled" ? null : await quoteOfOrder(db, orderId);
  const files = quote
    ? await db
        .select({ id: salesQuoteFiles.id, name: salesQuoteFiles.name, contentType: salesQuoteFiles.contentType, bytes: salesQuoteFiles.bytes })
        .from(salesQuoteFiles)
        // The customer's own photos are not invoice attachments.
        .where(and(eq(salesQuoteFiles.quoteId, quote.id), ne(salesQuoteFiles.kind, "photo")))
        .orderBy(asc(salesQuoteFiles.createdAt))
    : [];
  const vatRate = Number(quote?.vatRate ?? order.vatRate) || 0;
  const factor = 1 + vatRate / 100;

  const lines: InvoiceDraftLine[] = quote && quote.lines.length
    ? quote.lines.map((line) => ({
        label: line.description || "—",
        ...(line.service ? { detail: names.get(line.service) ?? line.service } : {}),
        qty: line.qty,
        unitNet: line.unitNet,
      }))
    : netLinesMatching(
        snapshotLines(order).map((line) => ({ label: line.label, qty: 1, unitNet: Math.round((line.amount / factor) * 100) / 100 })),
        cents(order.totalGross),
        vatRate,
      );

  // A visit can cover several services on one price line. For a custom
  // service the quote key is more specific than the order enum fallback.
  const serviceKeys = new Set<string>([quote?.service || order.serviceType]);
  if (quote) {
    for (const key of (order.answers?.services?.value ?? "").split(",")) {
      if (/^[a-z0-9][a-z0-9-]{1,59}$/.test(key)) serviceKeys.add(key);
    }
    for (const line of quote.lines) if (line.service) serviceKeys.add(line.service);
  }

  // A team edit can deliberately clear the destination. Only old orders
  // missing it and without an edit need to fall back to the quoted address.
  const destination = order.destinationAddress
    ?? (order.answers?.["addr.to.text"]?.byTeam ? "" : bookingAddress(quote?.booking ?? null, "to"));

  // Someone else pays: the invoice is theirs alone, without the booker's company.
  const companyName = order.billing?.payer === "other" ? "" : (await companyForOrder(order)) || quote?.company?.trim() || "";
  const issueDate = businessToday();

  return {
    orderId: order.id,
    orderReference: order.reference,
    orderTotal: order.totalGross,
    quote: quote ? { id: quote.id, number: quote.number, files } : null,
    customer: {
      ...invoiceRecipient(order),
      company: companyName,
      address: await billingAddressOf(db, order),
      vatId: "",
    },
    details: {
      customerType: (quote?.customerType ?? (companyName ? "business" : "private")) as "private" | "business",
      services: [...serviceKeys].map((key) => names.get(key) ?? SERVICE_DE[key] ?? key),
      serviceFrom: order.scheduledDate ?? "",
      serviceTo: order.scheduledSecondDate ?? "",
      fromAddress: order.originAddress || bookingAddress(quote?.booking ?? null, "from") || bookingAddress(quote?.booking ?? null, "service") || "",
      toAddress: destination ?? "",
      description: "",
      notes: "",
    },
    lines,
    vatRate,
    issueDate,
    dueDate: addDays(issueDate, company.paymentTermDays),
    paymentTermDays: company.paymentTermDays,
  };
}

/** `userId` is who issued it; null when the system drafted it on its own (an order completed or cancelled with a fee). */
export async function issueInvoice(orderId: string, userId: string | null, context: ActorContext, inTx?: Tx, draft?: InvoiceDraft): Promise<InvoiceRow> {
  if (inTx) return issueInvoiceIn(inTx, orderId, userId, context, draft);
  return db.transaction((tx) => issueInvoiceIn(tx, orderId, userId, context, draft));
}

async function issueInvoiceIn(tx: Tx, orderId: string, userId: string | null, context: ActorContext, draft?: InvoiceDraft): Promise<InvoiceRow> {
  {
    // Locked so a second "Create" for the same order waits here and then sees
    // the first invoice, rather than both passing the check below.
    const [row] = await tx.select().from(orders).where(eq(orders.id, orderId)).for("update").limit(1);
    if (!row) throw AppError.notFound("Order");

    await assertInvoiceable(tx, row);
    const order = billedOrder(row);

    if (!draft && !(cents(order.totalGross) > 0)) {
      throw AppError.unprocessable("The order has no price yet.");
    }

    const [existing] = await tx
      .select({ id: invoices.id, number: invoices.number })
      .from(invoices)
      .where(and(eq(invoices.orderId, order.id), ne(invoices.status, "cancelled")))
      .limit(1);

    if (existing) {
      throw AppError.conflict("CONFLICT", `This order already has invoice ${existing.number}.`, { invoiceId: existing.id, number: existing.number });
    }

    const company = await loadCompany(tx);
    const issueDate = businessToday();
    const number = await nextNumber(tx, Number(issueDate.slice(0, 4)));

    const custom = draft ? keepOrderAmounts(draftTotals(draft), order) : null;
    if (custom && !(custom.grossC > 0)) throw AppError.unprocessable("The invoice total must be above zero.");
    const grossC = custom ? custom.grossC : cents(order.totalGross);
    const vatRate = draft ? draft.vatRate : Number(order.vatRate) || 0;
    // VAT is contained in the gross, so the net is worked back out of it.
    const netC = custom ? custom.netC : Math.round(grossC / (1 + vatRate / 100));
    // Someone else pays: the invoice is theirs alone, without the booker's company.
    const company_ = order.billing?.payer === "other" ? undefined : ((await companyForOrder(order)) ?? undefined);

    let quoteId: string | null = null;
    if (draft?.quoteId) {
      const [own] = await tx.select({ id: salesQuotes.id }).from(salesQuotes).where(and(eq(salesQuotes.id, draft.quoteId), eq(salesQuotes.orderId, order.id))).limit(1);
      if (!own) throw AppError.unprocessable("That quote does not belong to this order.");
      quoteId = own.id;
    } else if (draft?.quoteId !== null) {
      quoteId = (await quoteOfOrder(tx, order.id))?.id ?? null;
    }

    const base: CustomerSnapshot = {
      ...invoiceRecipient(order),
      // Billed to the billing address given when booking, else the profile
      // address; never an address of the job (see billingAddressOf).
      address: await billingAddressOf(tx, order),
      ...(company_ ? { company: company_ } : {}),
      reference: order.reference,
      serviceType: order.serviceType,
      serviceDates: [order.scheduledDate, order.scheduledSecondDate].filter((day): day is string => Boolean(day)),
    };
    const details = draft ? cleanDetails(draft.details) : {};
    const customer: CustomerSnapshot = draft
      ? (() => {
          const own: CustomerSnapshot = { ...base, name: draft.customer.name.trim() || base.name };
          for (const key of ["company", "email", "phone", "address", "vatId"] as const) {
            const value = trimmed(draft.customer[key]);
            if (value) own[key] = value;
            else delete own[key];
          }
          const dates = [details.serviceFrom, details.serviceTo].filter((day): day is string => Boolean(day));
          if (dates.length) own.serviceDates = dates;
          return own;
        })()
      : base;
    const dueDate = draft?.dueDate && draft.dueDate >= issueDate ? draft.dueDate : addDays(issueDate, company.paymentTermDays);

    const [created] = await tx
      .insert(invoices)
      .values({
        number,
        orderId: order.id,
        status: "draft",
        issueDate,
        dueDate,
        lines: custom ? custom.lines : snapshotLines(order),
        netAmount: (netC / 100).toFixed(2),
        vatRate: vatRate.toFixed(2),
        vatAmount: ((grossC - netC) / 100).toFixed(2),
        totalGross: (grossC / 100).toFixed(2),
        customer,
        seller: company.seller,
        quoteId,
        details,
        createdBy: userId,
      })
      .returning();

    await recordAudit(
      {
        actor: context.actor,
        action: "invoice.created",
        entityType: "invoice",
        entityId: created!.id,
        entityLabel: number,
        changes: {
          number,
          orderId: order.id,
          reference: order.reference,
          totalGross: created!.totalGross,
          customer: order.contactName,
          ...(context.approvalId ? { approvalId: context.approvalId, approvedBy: context.approvedBy ?? null } : {}),
        },
        ipAddress: context.ipAddress,
        requestId: context.requestId,
      },
      tx,
    );

    return created!;
  }
}

/**
 * An invoice the system drafted on its own follows the order's price until it
 * is sent: extra hours added after the job land on it. Its number and dates
 * stay. A draft someone wrote by hand, or one already sent, is left alone.
 * Returns false when the order's live invoice is not such a draft.
 */
export async function followOrderPrice(tx: Tx, invoiceId: string, order: OrderRow): Promise<boolean> {
  const [invoice] = await tx.select().from(invoices).where(eq(invoices.id, invoiceId)).for("update").limit(1);
  if (!invoice || invoice.status !== "draft" || invoice.createdBy !== null || invoice.sentAt) return false;
  const billed = billedOrder(order);
  const grossC = cents(billed.totalGross);
  const vatRate = Number(billed.vatRate) || 0;
  const netC = Math.round(grossC / (1 + vatRate / 100));
  await tx
    .update(invoices)
    .set({
      lines: snapshotLines(billed),
      netAmount: (netC / 100).toFixed(2),
      vatRate: vatRate.toFixed(2),
      vatAmount: ((grossC - netC) / 100).toFixed(2),
      totalGross: (grossC / 100).toFixed(2),
      updatedAt: new Date(),
    })
    .where(eq(invoices.id, invoiceId));
  return true;
}

// ── Status changes and payment ────────────────────────────────────────────

/**
 * Keeps the order's payment ledger in step with the invoice: marking it paid
 * books whatever was still open as a balance payment referenced by the
 * invoice number, and undoing the payment takes exactly that entry back out.
 * Without this the order still showed money owing after the invoice was paid.
 */
async function bookInvoicePayment(tx: Tx, invoice: InvoiceRow, paid: boolean, userId: string): Promise<void> {
  const [order] = await tx
    .select({ id: orders.id, totalGross: orders.totalGross, paidAmount: orders.paidAmount })
    .from(orders)
    .where(eq(orders.id, invoice.orderId))
    .for("update")
    .limit(1);
  if (!order) return;

  if (paid) {
    const open = Math.min(cents(invoice.totalGross), cents(order.totalGross)) - cents(order.paidAmount);
    if (open <= 0) return;
    await tx.insert(payments).values({
      orderId: order.id,
      amount: (open / 100).toFixed(2),
      kind: "balance",
      method: "bank_transfer",
      reference: invoice.number,
      note: "Invoice marked paid",
      recordedBy: userId,
    });
    await tx
      .update(orders)
      .set({ paidAmount: ((cents(order.paidAmount) + open) / 100).toFixed(2), updatedAt: new Date() })
      .where(eq(orders.id, order.id));
    return;
  }

  const booked = await tx
    .select({ id: payments.id, amount: payments.amount })
    .from(payments)
    .where(and(eq(payments.orderId, order.id), eq(payments.reference, invoice.number), eq(payments.kind, "balance")));
  if (!booked.length) return;
  const total = booked.reduce((sum, row) => sum + cents(row.amount), 0);
  await tx.delete(payments).where(inArray(payments.id, booked.map((row) => row.id)));
  await tx
    .update(orders)
    .set({ paidAmount: (Math.max(0, cents(order.paidAmount) - total) / 100).toFixed(2), updatedAt: new Date() })
    .where(eq(orders.id, order.id));
}

/**
 * The customer's receipt for the rest an invoice settled: marking it paid
 * books what was still open (above), and the customer is told, as for a
 * payment the office enters itself. Called after the commit by whoever
 * marked it paid; nothing is sent when nothing was open.
 */
export async function sendInvoicePaidReceipt(invoiceId: string): Promise<void> {
  const [invoice] = await db.select({ number: invoices.number, orderId: invoices.orderId, status: invoices.status }).from(invoices).where(eq(invoices.id, invoiceId)).limit(1);
  if (!invoice || invoice.status !== "paid") return;
  const [payment] = await db
    .select({ amount: payments.amount, method: payments.method })
    .from(payments)
    .where(and(eq(payments.orderId, invoice.orderId), eq(payments.reference, invoice.number), eq(payments.kind, "balance")))
    .orderBy(sql`${payments.recordedAt} desc`)
    .limit(1);
  if (!payment) return;
  const [order] = await db.select().from(orders).where(eq(orders.id, invoice.orderId)).limit(1);
  if (!order) return;
  await sendPaymentReceiptMail(order, { amount: payment.amount, kind: "balance", method: payment.method });
}

/** What the office asks of an invoice by hand: pay or un-pay it, mark it sent, cancel it. */
export interface InvoiceStatusChange {
  /** Mark as paid, or undo the payment. */
  paid?: boolean | undefined;
  /** "sent": handed over some other way than by email; "cancelled": voided. */
  status?: "sent" | "paid" | "cancelled" | undefined;
  /** Why a sent invoice is cancelled; printed on the cancellation invoice. */
  reason?: string | undefined;
}

/**
 * Applies a hand-made status change inside the caller's transaction, and
 * returns the invoice as it now is (unchanged when there was nothing to do).
 */
/**
 * What changes when an invoice first leaves the office (emailed, handed over,
 * or paid on the spot): until then it was a draft, and a draft can wait. It is
 * issued with the seller as Settings has it now (a draft made before the
 * company data was filled in would otherwise go out without it), with a due
 * date that has not already passed, and only with what § 14 UStG requires of
 * the seller: an address and a VAT ID or tax number.
 */
export async function prepareFirstIssue(
  runner: Pick<Tx, "select">,
  invoice: Pick<InvoiceRow, "sentAt" | "dueDate"> & Partial<Pick<InvoiceRow, "orderId" | "totalGross">>,
  /** false when money already arrived (a payment booked or imported): that is never refused, the data is only brought up to date. */
  strict = true,
): Promise<Pick<InvoiceRow, "seller" | "dueDate"> | null> {
  if (invoice.sentAt) return null;
  const company = await loadCompany(runner as Tx);
  const seller = company.seller;
  if (!strict) return { seller, dueDate: invoice.dueDate };
  if (invoice.orderId) await assertOrderStillBillable(runner, invoice.orderId, invoice.totalGross);
  if (!seller.vatId?.trim() && !seller.taxNumber?.trim()) {
    throw AppError.unprocessable("The company's VAT ID or tax number is missing. Add it under Settings → Company details, then send the invoice.", { reason: "COMPANY_TAX_ID_MISSING" });
  }
  if (!seller.address?.trim()) {
    throw AppError.unprocessable("The company address is missing. Add it under Settings → Company details, then send the invoice.", { reason: "COMPANY_ADDRESS_MISSING" });
  }
  // The invoice asks for a bank transfer: without an IBAN there is nowhere to pay.
  if (!seller.iban?.trim()) {
    throw AppError.unprocessable("The company's IBAN is missing. Add it under Settings → Company details, then send the invoice.", { reason: "COMPANY_IBAN_MISSING" });
  }
  const due = addDays(businessToday(), company.paymentTermDays);
  return { seller, dueDate: invoice.dueDate < due ? due : invoice.dueDate };
}

/**
 * A draft is checked against its order again when it is first issued. The
 * report found RE-2026-0001 sent in full for an order cancelled after the
 * draft was made, while the customer's withdrawal sat unanswered.
 */
async function assertOrderStillBillable(runner: Pick<Tx, "select">, orderId: string, invoiceTotal: string | undefined): Promise<void> {
  const [order] = await runner
    .select({ status: orders.status, fee: orders.cancellationFee, reference: orders.reference })
    .from(orders)
    .where(eq(orders.id, orderId))
    .limit(1);
  if (!order) return;
  if (order.status === "cancelled") {
    const feeC = cents(order.fee ?? "0");
    if (invoiceTotal === undefined || cents(invoiceTotal) !== feeC) {
      throw AppError.unprocessable(
        "The order was cancelled after this invoice was drafted. Cancel this draft; a cancellation fee is invoiced on its own.",
        { reason: "ORDER_CANCELLED_SINCE_DRAFT" },
      );
    }
  }
  const [withdrawal] = await runner
    .select({ id: schema.leads.id })
    .from(schema.leads)
    .where(and(eq(schema.leads.kind, "withdrawal"), eq(schema.leads.status, "new"), sql`${schema.leads.data}->>'orderId' = ${orderId}`))
    .limit(1);
  if (withdrawal) {
    throw AppError.unprocessable(
      "The customer has withdrawn from this order and the withdrawal is still open in the website inbox. Deal with it there before sending an invoice.",
      { reason: "ORDER_WITHDRAWAL_OPEN" },
    );
  }
}

export async function changeInvoiceStatus(
  tx: Tx,
  id: string,
  body: InvoiceStatusChange,
  userId: string,
  context: ActorContext,
  /** When the payment was received, if not now (an imported payment carries its own date). */
  paidAt?: Date,
): Promise<InvoiceRow> {
  const wantsPaid = body.paid === true || body.status === "paid";

  const [invoice] = await tx.select().from(invoices).where(eq(invoices.id, id)).for("update").limit(1);
  if (!invoice) throw AppError.notFound("Invoice");

  const now = new Date();
  let patch: Partial<InvoiceRow> | null = null;
  let action = "";

  if (wantsPaid) {
    if (invoice.status === "cancelled") throw AppError.unprocessable("A cancelled invoice cannot be paid.");
    if (invoice.status !== "paid") {
      // Paid straight from the draft (cash on the day): it is issued now.
      patch = { status: "paid", paidAt: paidAt ?? now, ...(invoice.status === "draft" ? await prepareFirstIssue(tx, invoice, false) : {}) };
      action = "invoice.paid";
    }
  } else if (body.paid === false) {
    if (invoice.status === "paid") {
      patch = { status: invoice.sentAt ? "sent" : "draft", paidAt: null };
      action = "invoice.payment_undone";
    }
  } else if (body.status === "sent") {
    if (invoice.status === "cancelled") throw AppError.unprocessable("A cancelled invoice cannot be sent.");
    if (invoice.status === "draft") {
      patch = { status: "sent", sentAt: now, ...(await prepareFirstIssue(tx, invoice)) };
      action = "invoice.marked_sent";
    }
  } else if (body.status === "cancelled") {
    if (invoice.status === "paid") throw AppError.unprocessable("Undo the payment before cancelling the invoice.");
    if (invoice.status !== "cancelled") {
      patch = { status: "cancelled" };
      action = "invoice.cancelled";
    }
  }

  if (!patch) return invoice;

  // A sent invoice is reversed by a cancellation invoice, never just marked:
  // the customer and the books have it. A draft never left the office.
  const cancellation = action === "invoice.cancelled" && invoice.sentAt ? await issueCancellation(tx, invoice, userId, body.reason ?? null) : null;

  const [row] = await tx
    .update(invoices)
    .set({ ...patch, updatedAt: now })
    .where(eq(invoices.id, id))
    .returning();

  if (action === "invoice.paid" || action === "invoice.payment_undone") {
    await bookInvoicePayment(tx, invoice, action === "invoice.paid", userId);
  }

  await recordAudit(
    {
      actor: context.actor,
      action,
      entityType: "invoice",
      entityId: id,
      entityLabel: invoice.number,
      changes: {
        number: invoice.number,
        status: { from: invoice.status, to: row!.status },
        totalGross: invoice.totalGross,
        ...(cancellation ? { cancellationInvoice: cancellation.number } : {}),
        ...(context.approvalId ? { approvalId: context.approvalId, approvedBy: context.approvedBy ?? null } : {}),
      },
      ipAddress: context.ipAddress,
      requestId: context.requestId,
    },
    tx,
  );

  if (cancellation) {
    const [fresh] = await tx.select().from(invoices).where(eq(invoices.id, id)).limit(1);
    return fresh!;
  }
  return row!;
}
