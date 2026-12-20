import { dayDe, euroDe } from "../../lib/pdf.js";
import { brandedWorkbook, type KitColumn } from "../../lib/excel-kit.js";
import { createKitDocument } from "../../lib/pdf-kit.js";
import type { CustomerSnapshot, InvoiceRow } from "./invoices.service.js";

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
  // A cancellation invoice (Stornorechnung) is shaped as an invoice with
  // `details.cancels`: same layout, its own number and no payment due.
  const storno = Boolean(details.cancels);
  const meta: [string, string][] = storno
    ? [
        ["Storno-Nr.", invoice.number],
        ["Datum", dayDe(invoice.issueDate)],
        ["Zur Rechnung", details.cancels ?? ""],
        ["Leistungsdatum", dates.length ? dates.map(dayDe).join(" – ") : "wie Rechnung"],
        ...(reference ? ([["Auftrag", reference]] as [string, string][]) : []),
      ]
    : [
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
  return { customer, seller, details, rate, rateText, sellerName, detailed, meta, service, storno };
}

/**
 * The invoice (or cancellation invoice) as a PDF, on the same letterhead as
 * every other customer document (lib/pdf-kit.ts): § 14 UStG details in the
 * meta block and the footer, positions with quantity and unit price when the
 * invoice has them, net / VAT / gross, and how to pay with a GiroCode.
 */
export async function renderInvoicePdf(input: InvoiceDocumentInput & { outstanding: string }): Promise<Buffer> {
  const { invoice } = input;
  const { customer, seller, details, rateText, sellerName, detailed, meta, service, storno } = facts(input);
  // Gross and tax are the original invoice. The transfer and GiroCode ask
  // only for what is still owed after payments on the order.
  const grossC = Math.round(Number(invoice.totalGross) * 100);
  const dueC = Math.round(Number(input.outstanding) * 100);
  if (!Number.isSafeInteger(dueC) || dueC < 0 || dueC > Math.max(grossC, 0)) throw new Error("Invalid invoice balance");
  const settled = !storno && invoice.status !== "cancelled" && (Boolean(invoice.paidAt) || invoice.status === "paid" || dueC === 0);
  const partial = !storno && invoice.status !== "cancelled" && !settled && dueC < grossC;
  const title = storno ? "Stornorechnung" : "Rechnung";
  const kit = await createKitDocument({
    title,
    number: invoice.number,
    company: {
      name: sellerName,
      address: seller.address ?? null,
      email: seller.email ?? null,
      phone: seller.phone ?? null,
      website: seller.website ?? null,
      register: seller.register ?? null,
      vatId: seller.vatId ?? null,
      taxNumber: seller.taxNumber ?? null,
      managingDirector: seller.managingDirector ?? null,
      iban: seller.iban ?? null,
      bic: seller.bic ?? null,
      bank: seller.bank ?? null,
    },
  });

  kit.letterhead();
  kit.addressBlock({
    wrapMetaValues: true,
    recipient: [
      customer.company || customer.name,
      ...(customer.company ? [customer.name] : []),
      ...addressLines(customer.address),
      ...(customer.vatId ? [`USt-IdNr. ${customer.vatId}`] : []),
    ].filter(Boolean),
    meta,
  });
  kit.title(title, invoice.status === "cancelled" ? "STORNIERT" : settled && grossC > 0 ? "BEZAHLT" : undefined);

  // Street over town, as an address is read.
  const shown = service.map(([label, value]): [string, string] => [label, label === "Leistungen" ? value : value.split(/,\s*/).join("\n")]);
  if (shown.length) kit.facts(shown, Math.min(shown.length, 3));
  if (details.description) kit.paragraph(details.description, { gap: 12 });

  const money = (amount: number) => (amount < 0 ? `−${euroDe(Math.abs(amount))}` : euroDe(amount));
  if (detailed) {
    kit.table(
      [
        { title: "Leistung", width: 0 },
        { title: "Menge", width: 62, align: "right" },
        { title: "Einzelpreis netto", width: 88, align: "right" },
        { title: "Betrag brutto", width: 84, align: "right" },
      ],
      invoice.lines.map((line, index) => ({
        cells: [
          `${index + 1}.  ${line.label}`,
          typeof line.qty === "number" ? `${qtyDe(line.qty)}${line.unit ? ` ${line.unit}` : ""}` : "",
          typeof line.unitNet === "number" ? euroDe(line.unitNet) : "",
          money(line.amount),
        ],
        ...(line.detail ? { detail: line.detail } : {}),
      })),
    );
  } else {
    kit.table(
      [
        { title: "Leistung", width: 0 },
        { title: "Betrag brutto", width: 96, align: "right" },
      ],
      invoice.lines.map((line, index) => ({ cells: [`${index + 1}.  ${line.label}`, money(line.amount)], ...(line.detail ? { detail: line.detail } : {}) })),
    );
  }

  kit.totals([
    { label: "Nettobetrag", value: money(Number(invoice.netAmount)) },
    { label: `Umsatzsteuer ${rateText}`, value: money(Number(invoice.vatAmount)) },
    { label: storno ? "Stornobetrag" : "Rechnungsbetrag", value: money(Number(invoice.totalGross)), strong: !partial, accent: !storno && !partial && !settled && invoice.status !== "cancelled" },
    ...(partial ? [
      { label: "Bereits gezahlt", value: money((grossC - dueC) / 100) },
      { label: "Restbetrag", value: money(dueC / 100), strong: true, accent: true },
    ] : []),
  ]);

  if (details.notes) {
    kit.callout("Bemerkungen", details.notes);
  }

  // Settings may hold the office's own wording; an empty one prints nothing.
  const own = seller.textsSet === "1";
  if (storno) {
    kit.paragraph(`Diese Stornorechnung hebt die Rechnung ${details.cancels} vollständig auf. Ein bereits gezahlter Betrag wird erstattet.${details.cancelReason ? `\nGrund: ${details.cancelReason}` : ""}`);
  } else if (invoice.status === "cancelled") {
    kit.callout(
      "Storniert",
      details.cancellation
        ? `Diese Rechnung wurde durch die Stornorechnung ${details.cancellation.number} vom ${dayDe(details.cancellation.issueDate)} aufgehoben und ist nicht zu bezahlen.`
        : "Diese Rechnung wurde storniert und ist nicht zu bezahlen.",
    );
  } else if (settled) {
    kit.callout(grossC > 0 ? "Bezahlt" : "Kein offener Betrag", invoice.paidAt ? `Betrag dankend erhalten am ${instantDe(invoice.paidAt)}.` : "Keine weitere Zahlung erforderlich.");
  } else {
    // Custom reminders may still refer to the full invoice amount.
    const ask = partial
      ? `Bitte überweisen Sie nur den Restbetrag von ${money(dueC / 100)} bis zum ${dayDe(invoice.dueDate)} unter Angabe der Rechnungsnummer.`
      : own
      ? (seller.paymentText ?? "").replace(/\{datum\}/g, dayDe(invoice.dueDate)).replace(/\{nummer\}/g, invoice.number)
      : `Bitte überweisen Sie den Rechnungsbetrag bis zum ${dayDe(invoice.dueDate)} unter Angabe der Rechnungsnummer.`;
    if (seller.iban) {
      await kit.payment({ title: `Zahlbar bis ${dayDe(invoice.dueDate)}`, intro: ask, amount: dueC / 100, reference: invoice.number });
    } else if (ask) {
      kit.paragraph(ask);
    }
  }

  const closing = storno ? "" : own ? seller.closingText ?? "" : "Vielen Dank für Ihren Auftrag.";
  if (closing) kit.paragraph(closing, { gap: 0 });

  return kit.end();
}

/**
 * The invoice as an Excel workbook on the shared template (lib/excel-kit.ts):
 * letterhead, the invoice's facts, the customer, the positions as a real
 * Excel table and net / VAT / gross under it.
 */
export async function renderInvoiceXlsx(input: InvoiceDocumentInput): Promise<Buffer> {
  const { invoice } = input;
  const { customer, seller, details, rateText, sellerName, meta, service, storno } = facts(input);
  const kit = await brandedWorkbook({
    lang: "de",
    company: { name: sellerName, address: seller.address ?? null, email: seller.email ?? null, phone: seller.phone ?? null, vatId: seller.vatId ?? null },
  });
  const columns: KitColumn[] = [
    { key: "pos", label: "Pos.", type: "number", width: 7 },
    { key: "label", label: "Leistung", width: 38 },
    { key: "detail", label: "Details", width: 30 },
    { key: "qty", label: "Menge", type: "number", width: 12 },
    { key: "unit", label: "Einheit", width: 12 },
    { key: "unitNet", label: "Einzelpreis netto", type: "money", width: 18 },
    { key: "amount", label: "Betrag brutto", type: "money", width: 18 },
  ];
  const span = columns.length;
  const title = `${storno ? "Stornorechnung" : "Rechnung"} ${invoice.number}`;
  const sheet = kit.sheet(storno ? "Stornorechnung" : "Rechnung", {
    title,
    subtitle: invoice.status === "cancelled" ? `${sellerName}  ·  STORNIERT` : sellerName,
    columns: span,
    landscape: false,
  });

  // Column widths first, so the facts above the table line up with it.
  columns.forEach((column, index) => {
    sheet.getColumn(index + 2).width = column.width ?? 12;
  });
  let row = kit.heading(sheet, 6, storno ? "Stornorechnung" : "Rechnung", span);
  row = kit.facts(sheet, row, meta.map(([label, value]) => [label, value] as [string, string]), span);

  const who = ([
    ["Firma", customer.company],
    ["Name", customer.name],
    ["Adresse", customer.address],
    ["E-Mail", customer.email],
    ["Telefon", customer.phone],
    ["USt-IdNr.", customer.vatId],
  ] as [string, string | undefined][]).filter((pair): pair is [string, string] => Boolean(pair[1]));
  row = kit.heading(sheet, row, "Kunde", span);
  row = kit.facts(sheet, row, who, span);

  if (service.length || details.description) {
    row = kit.heading(sheet, row, "Leistungsbeschreibung", span);
    row = kit.facts(sheet, row, [...service, ...(details.description ? ([["Beschreibung", details.description]] as [string, string][]) : [])], span);
  }

  row = kit.heading(sheet, row, "Positionen", span);
  row = kit.table(
    sheet,
    row,
    columns,
    invoice.lines.map((line, index) => ({
      pos: index + 1,
      label: line.label,
      detail: line.detail ?? "",
      qty: line.qty ?? null,
      unit: line.unit ?? "",
      unitNet: line.unitNet ?? null,
      amount: line.amount,
    })),
    { name: `Positionen ${invoice.number}`, freeze: false },
  );
  row = kit.summary(
    sheet,
    row - 1,
    [
      { label: "Nettobetrag", value: Number(invoice.netAmount) },
      { label: `Umsatzsteuer ${rateText}`, value: Number(invoice.vatAmount) },
      { label: storno ? "Gutschriftsbetrag" : "Rechnungsbetrag", value: Number(invoice.totalGross), strong: true },
    ],
    span,
  );
  if (details.notes) {
    row = kit.heading(sheet, row, "Bemerkungen", span);
    kit.note(sheet, row, details.notes, span, { colour: "FF1D2220" });
  }
  return kit.finish();
}
