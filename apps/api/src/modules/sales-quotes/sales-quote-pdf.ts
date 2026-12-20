import { dayDe, euroDe } from "../../lib/pdf.js";
import { createKitDocument, type KitCompany, type TableRow } from "../../lib/pdf-kit.js";
import { greetingName } from "../../lib/names.js";

/**
 * The PDF of a quote the office writes by hand (Quotes & visits), attached to
 * the email that sends it. Same letterhead as every other customer document
 * (lib/pdf-kit.ts), with the price table a hand-written quote has: every line
 * with its quantity, unit price and amount, grouped by service.
 */
export interface SalesQuotePdfInput {
  number: string;
  issuedAt: Date;
  validUntil: string | null;
  customer: { name: string; firstName?: string | null; company: string | null; address: string | null };
  lines: { description: string; qty: number; unitNet: number; group: string | null }[];
  vatRate: number;
  totals: { net: number; vatAmount: number; gross: number };
  company: KitCompany;
}

export async function renderSalesQuotePdf(input: SalesQuotePdfInput): Promise<{ filename: string; data: Buffer }> {
  const kit = await createKitDocument({ title: "Angebot", number: input.number, company: input.company, issuedAt: input.issuedAt });
  const issued = new Intl.DateTimeFormat("de-DE", { dateStyle: "medium", timeZone: "Europe/Berlin" }).format(input.issuedAt);

  kit.letterhead();
  kit.addressBlock({
    recipient: [input.customer.company ?? "", input.customer.name, ...(input.customer.address ?? "").split(/,\s*|\n/)].filter(Boolean),
    meta: [
      ["Angebotsnr.", input.number],
      ["Datum", issued],
      ...(input.validUntil ? ([["Gültig bis", dayDe(input.validUntil)]] as [string, string][]) : []),
    ],
  });
  kit.title("Angebot");
  // Greeted by name, as the order documents do.
  const name = greetingName(input.customer.firstName, input.customer.name);
  kit.paragraph(name ? `Guten Tag ${name},` : "Guten Tag,", { gap: 4 });
  kit.paragraph(
    `vielen Dank für Ihr Interesse. Gerne bieten wir Ihnen die folgenden Leistungen an${input.validUntil ? ` – dieses Angebot gilt bis zum ${dayDe(input.validUntil)}` : ""}.`,
    { gap: 14 },
  );

  const qtyText = (qty: number) => qty.toLocaleString("de-DE", { maximumFractionDigits: 2 });
  const rows: TableRow[] = [];
  let group: string | null = null;
  let position = 0;
  for (const line of input.lines) {
    if (line.group && line.group !== group) rows.push({ cells: [], group: line.group });
    group = line.group;
    position += 1;
    rows.push({
      cells: [
        `${position}.  ${line.description}`,
        qtyText(line.qty),
        euroDe(line.unitNet),
        euroDe(Math.round(line.qty * line.unitNet * 100) / 100),
      ],
    });
  }
  kit.table(
    [
      { title: "Leistung", width: 0 },
      { title: "Menge", width: 52, align: "right" },
      { title: "Einzelpreis netto", width: 88, align: "right" },
      { title: "Betrag netto", width: 84, align: "right" },
    ],
    rows,
  );

  kit.totals([
    { label: "Nettobetrag", value: euroDe(input.totals.net) },
    { label: `Umsatzsteuer ${input.vatRate.toLocaleString("de-DE")} %`, value: euroDe(input.totals.vatAmount) },
    { label: "Gesamtbetrag", value: euroDe(input.totals.gross), strong: true, accent: true },
  ]);

  kit.paragraph("Sie können das Angebot bequem in Ihrem Kundenkonto oder per Antwort auf unsere E-Mail annehmen. Wir freuen uns auf Ihren Auftrag.", { gap: 12 });
  const contact = [input.company.phone ? `telefonisch unter ${input.company.phone}` : "", input.company.email ? `per E-Mail an ${input.company.email}` : ""].filter(Boolean).join(" oder ");
  kit.closing(`Bei Fragen erreichen Sie uns ${contact || "jederzeit"}.`, `Ihr Team von ${input.company.name}`);

  return { filename: `Angebot-${input.number}.pdf`, data: await kit.end() };
}
