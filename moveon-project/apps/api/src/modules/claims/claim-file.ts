import { DAMAGE_DOCUMENT_KEYS, assessDamageCase, damageItemAmount, type DamageDocument } from "@mon/core";
import type { DamageCaseFile } from "@mon/db/schema";
import { z } from "zod";

import { dayDe, euroDe, fontFiles } from "../../lib/pdf.js";
import { createKitDocument, kitColors } from "../../lib/pdf-kit.js";
import type { CompanyData } from "../invoices/invoice-company.js";
import { calendarDay } from "../../lib/schemas.js";

const text = (max: number) => z.string().trim().max(max).optional();
const day = z.union([z.literal(""), calendarDay]).optional();
const amount = z.number().min(0).max(10_000_000).nullable().optional();
const flag = z.boolean().nullable().optional();

export const caseFileSchema = z.object({
  kind: z.enum(["cargo", "building", "vehicle", "person", "other"]).optional(),
  insurer: z
    .object({
      name: text(160),
      insuranceType: z.enum(["carrier_liability", "business_liability", "transport", "vehicle", "other"]).optional(),
      policyNumber: text(80),
      claimNumber: text(80),
      broker: text(160),
      contact: text(160),
      email: text(254),
      phone: text(60),
      reportedOn: day,
    })
    .optional(),
  contract: z
    .object({
      volumeM3: z.number().min(0).max(10_000).nullable().optional(),
      liabilityBasis: z.enum(["hgb", "extended", "other"]).optional(),
      extendedSum: amount,
      moveDate: day,
      deliveredOn: day,
      loadingAddress: text(300),
      unloadingAddress: text(300),
    })
    .optional(),
  incident: z
    .object({
      date: day,
      time: z.union([z.literal(""), z.string().regex(/^\d{2}:\d{2}$/)]).optional(),
      place: text(300),
      phase: z.enum(["packing", "loading", "transport", "unloading", "assembly", "storage", "other"]).optional(),
      howItHappened: text(6000),
      discoveredOn: day,
      visible: flag,
      noticeOn: day,
      noticeForm: z.enum(["delivery_receipt", "written", "email", "phone", "in_person"]).optional(),
      reservationOnReceipt: flag,
      reservationText: text(1000),
    })
    .optional(),
  police: z.object({ involved: flag, station: text(200), fileNumber: text(80) }).optional(),
  witnesses: z.array(z.object({ name: z.string().trim().min(1).max(160), contact: text(200) })).max(10).optional(),
  claimant: z
    .object({
      name: text(160),
      address: text(300),
      phone: text(60),
      email: text(254),
      iban: text(42),
      accountHolder: text(160),
      vatDeductible: flag,
    })
    .optional(),
  crew: z.object({ names: text(600), teamLead: text(160), causedBy: text(160), vehiclePlate: text(20) }).optional(),
  items: z
    .array(
      z.object({
        id: z.string().trim().min(1).max(40),
        name: z.string().trim().min(1).max(200),
        makeModel: text(200),
        purchaseYear: text(10),
        purchasePrice: amount,
        damage: text(1000),
        repairable: flag,
        repairCost: amount,
        replacementValue: amount,
        currentValue: amount,
        claimed: amount,
      }),
    )
    .max(100)
    .optional(),
  documents: z.partialRecord(z.enum(DAMAGE_DOCUMENT_KEYS), z.boolean()).optional(),
  payout: z
    .object({
      deductible: amount,
      insurerPaid: amount,
      insurerPaidOn: day,
      companyPaid: amount,
      customerPaidOn: day,
      method: text(200),
    })
    .optional(),
});

export type CaseFileInput = z.infer<typeof caseFileSchema>;

const KIND: Record<string, string> = {
  cargo: "Transportgut (Umzugsgut)",
  building: "Gebäude / Wohnung",
  vehicle: "Fahrzeug",
  person: "Personenschaden",
  other: "Sonstiges",
};
const INSURANCE: Record<string, string> = {
  carrier_liability: "Verkehrshaftungsversicherung (Umzug)",
  business_liability: "Betriebshaftpflichtversicherung",
  transport: "Transportversicherung (Wertdeklaration)",
  vehicle: "Kfz-Versicherung",
  other: "Sonstige Versicherung",
};
const PHASE: Record<string, string> = {
  packing: "Verpacken",
  loading: "Beladen",
  transport: "Transport",
  unloading: "Entladen",
  assembly: "Montage / Demontage",
  storage: "Einlagerung",
  other: "Sonstiges",
};
const NOTICE_FORM: Record<string, string> = {
  delivery_receipt: "Vermerk auf der Ablieferungsquittung",
  written: "Schriftlich",
  email: "E-Mail",
  phone: "Telefonisch",
  in_person: "Persönlich",
};
export const DOCUMENT_LABEL: Record<DamageDocument, string> = {
  photos: "Schadenfotos",
  damage_report: "Schadenprotokoll",
  delivery_receipt: "Ablieferungsquittung",
  contract: "Umzugsvertrag / Auftrag",
  inventory: "Umzugsgutliste / Packliste",
  purchase_receipts: "Kaufbelege / Wertnachweise",
  estimate: "Kostenvoranschlag / Gutachten",
  repair_invoice: "Reparaturrechnung",
  police_report: "Polizeibericht",
  correspondence: "Schriftverkehr mit dem Anspruchsteller",
  other: "Sonstige Unterlagen",
};
const SOLUTION: Record<string, string> = { none: "Noch offen", repair: "Reparatur", compensation: "Geldentschädigung", replacement: "Ersatzbeschaffung" };
const STATUS: Record<string, string> = { reported: "Gemeldet", checking: "In Prüfung", insurer: "Beim Versicherer", resolved: "Reguliert", rejected: "Abgelehnt" };

const yesNo = (value: boolean | null | undefined) => (value === true ? "Ja" : value === false ? "Nein" : "");
const euroOr = (value: number | null | undefined) => (typeof value === "number" ? euroDe(value) : "");

export interface DamageReportInput {
  claim: {
    caseNumber: string | null;
    item: string;
    description: string | null;
    status: string;
    source: string;
    solution: string | null;
    claimedAmount: string | null;
    approvedAmount: string | null;
    photos: string[] | null;
    createdAt: Date;
  };
  caseFile: DamageCaseFile;
  order: {
    reference: string;
    contactName: string;
    contactEmail: string;
    contactPhone: string;
    company: string | null;
    originAddress: string;
    destinationAddress: string | null;
    scheduledDate: string | null;
  } | null;
  company: CompanyData;
  files: { category: string; name: string; contentType: string; createdAt: Date; data: Buffer | null }[];
}

/**
 * The Schadenanzeige for the insurer, on the same letterhead as every other
 * document (lib/pdf-kit.ts): the case's key facts, numbered sections, the
 * damaged items with the claim and the liability limit, the documents
 * checklist, signature lines and the photos.
 */
export async function renderDamageReportPdf(input: DamageReportInput): Promise<Buffer> {
  const { claim, caseFile, order, company, files } = input;
  const seller = company.seller;
  const sellerName = seller.name || "m.on";
  const number = claim.caseNumber ?? "";
  const check = fontFiles() ? "✓" : "x";
  const kit = await createKitDocument({
    title: "Schadenanzeige",
    number,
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
  const { doc, left, right, width } = kit;

  const reportedPhotos = claim.photos?.length ?? 0;
  const assessment = assessDamageCase(caseFile, [...files.map((file) => file.category), ...(reportedPhotos ? ["photos"] : [])]);
  const contract = caseFile.contract ?? {};
  const incident = caseFile.incident ?? {};
  const insurer = caseFile.insurer ?? {};
  const claimant = caseFile.claimant ?? {};
  const crew = caseFile.crew ?? {};
  const police = caseFile.police ?? {};
  const payout = caseFile.payout ?? {};
  const today = new Intl.DateTimeFormat("de-DE", { timeZone: "Europe/Berlin", day: "2-digit", month: "2-digit", year: "numeric" }).format(new Date());

  kit.letterhead();
  kit.addressBlock({
    recipient: [insurer.name || "Versicherer", ...(insurer.contact ? [insurer.contact] : []), ...(insurer.email ? [insurer.email] : [])],
    meta: [
      ["Schadenfall", number || "—"],
      ["Stand", today],
      ...(insurer.claimNumber ? ([["Schaden-Nr.", insurer.claimNumber]] as [string, string][]) : []),
      ...(order ? ([["Auftrag", order.reference]] as [string, string][]) : []),
    ],
  });
  kit.title("Schadenanzeige", STATUS[claim.status]?.toUpperCase());
  kit.facts(
    [
      ["Versicherungsnehmer", [sellerName, seller.address].filter(Boolean).join(", ")],
      ["Art der Versicherung", insurer.insuranceType ? (INSURANCE[insurer.insuranceType] ?? "") : ""],
      ["Versicherungsschein-Nr.", insurer.policyNumber ?? ""],
      ["Schadenart", KIND[caseFile.kind ?? "cargo"] ?? ""],
      ["Gemeldet am", dayDe(insurer.reportedOn)],
      ["Forderung", euroDe(caseFile.items?.length ? assessment.itemsTotal : Number(claim.claimedAmount ?? 0))],
    ],
    3,
  );

  let sectionNo = 0;
  const section = (title: string) => {
    sectionNo += 1;
    kit.section(`${sectionNo}. ${title}`);
  };

  section("Auftrag und Haftung");
  const basis =
    contract.liabilityBasis === "extended"
      ? "Vereinbarte Haftungserweiterung / Wertdeklaration"
      : contract.liabilityBasis === "other"
        ? "Sonstige Vereinbarung"
        : "Gesetzliche Haftung nach § 451e HGB (620 € je m³ Laderaum)";
  kit.rows([
    ["Auftrag", order ? order.reference : ""],
    ["Auftraggeber", order ? [order.company, order.contactName].filter(Boolean).join(", ") : ""],
    ["Umzugstermin", dayDe(contract.moveDate || order?.scheduledDate || "")],
    ["Ablieferung am", dayDe(contract.deliveredOn)],
    ["Beladeort", contract.loadingAddress || order?.originAddress || ""],
    ["Entladeort", contract.unloadingAddress || order?.destinationAddress || ""],
    ["Umzugsvolumen", typeof contract.volumeM3 === "number" ? `${contract.volumeM3.toLocaleString("de-DE", { maximumFractionDigits: 2 })} m³` : ""],
    ["Haftungsgrundlage", basis],
    ["Haftungshöchstbetrag", assessment.liabilityLimit === null ? "" : euroDe(assessment.liabilityLimit)],
  ]);

  section("Schadenereignis");
  const noticeText =
    assessment.noticeStatus === "on_time"
      ? `Fristgerecht angezeigt (Frist bis ${dayDe(assessment.noticeDeadline)})`
      : assessment.noticeStatus === "late"
        ? `Verspätet angezeigt (Frist bis ${dayDe(assessment.noticeDeadline)})`
        : assessment.noticeStatus === "missing"
          ? `Anzeigedatum fehlt (Frist bis ${dayDe(assessment.noticeDeadline)})`
          : "Nicht prüfbar (Ablieferungsdatum oder Erkennbarkeit fehlt)";
  kit.rows([
    ["Gegenstand / Schaden", claim.item],
    ["Datum und Uhrzeit", [dayDe(incident.date), incident.time ? `${incident.time} Uhr` : ""].filter(Boolean).join(", ")],
    ["Schadenort", incident.place ?? ""],
    ["Phase", incident.phase ? (PHASE[incident.phase] ?? "") : ""],
    ["Festgestellt am", dayDe(incident.discoveredOn)],
    ["Äußerlich erkennbar", yesNo(incident.visible)],
    ["Angezeigt vom Kunden am", dayDe(incident.noticeOn)],
    ["Form der Anzeige", incident.noticeForm ? (NOTICE_FORM[incident.noticeForm] ?? "") : ""],
    ["Vorbehalt auf Quittung", [yesNo(incident.reservationOnReceipt), incident.reservationText ?? ""].filter(Boolean).join(" – ")],
    ["Frist nach § 451f HGB", noticeText],
    ...((incident.howItHappened || claim.description)?.trim() ? ([["Schadenhergang", (incident.howItHappened || claim.description)!.trim()]] as [string, string][]) : []),
  ]);

  section("Polizei und Zeugen");
  kit.rows([
    ["Polizei hinzugezogen", yesNo(police.involved)],
    ...(police.involved ? ([["Dienststelle", police.station ?? ""], ["Aktenzeichen", police.fileNumber ?? ""]] as [string, string][]) : []),
    ["Zeugen", (caseFile.witnesses ?? []).map((w) => [w.name, w.contact].filter(Boolean).join(", ")).join("\n")],
  ]);

  section("Beteiligte");
  kit.rows([
    ["Anspruchsteller", claimant.name || order?.contactName || ""],
    ["Anschrift", claimant.address ?? ""],
    ["Telefon / E-Mail", (claimant.name ? [claimant.phone, claimant.email] : [claimant.phone || order?.contactPhone, claimant.email || order?.contactEmail]).filter(Boolean).join(" · ")],
    ["Bankverbindung", [claimant.iban ? `IBAN ${claimant.iban}` : "", claimant.accountHolder ? `Kontoinhaber ${claimant.accountHolder}` : ""].filter(Boolean).join("\n")],
    ["Vorsteuerabzugsberechtigt", yesNo(claimant.vatDeductible)],
    ["Eingesetzte Mitarbeiter", crew.names ?? ""],
    ["Teamleitung", crew.teamLead ?? ""],
    ["Verursacht durch", crew.causedBy ?? ""],
    ["Fahrzeug (Kennzeichen)", crew.vehiclePlate ?? ""],
  ]);

  section("Beschädigte Gegenstände");
  const items = caseFile.items ?? [];
  const list = items.length ? items : [{ id: "1", name: claim.item, claimed: claim.claimedAmount ? Number(claim.claimedAmount) : null }];
  kit.table(
    [
      { title: "Gegenstand", width: 0 },
      { title: "Anschaffung", width: 72, align: "right" },
      { title: "Reparatur", width: 70, align: "right" },
      { title: "Zeitwert", width: 70, align: "right" },
      { title: "Forderung", width: 74, align: "right" },
    ],
    list.map((item, index) => {
      const detail = [("makeModel" in item ? item.makeModel : "") ?? "", ("damage" in item ? item.damage : "") ?? ""].filter(Boolean).join(" · ");
      const purchase = [("purchaseYear" in item ? item.purchaseYear : "") ?? "", "purchasePrice" in item && typeof item.purchasePrice === "number" ? euroDe(item.purchasePrice) : ""].filter(Boolean).join("\n");
      const repair = "repairable" in item ? (item.repairable === false ? "nicht möglich" : euroOr(item.repairCost)) : "";
      const value = "currentValue" in item ? euroOr(item.currentValue ?? item.replacementValue) : "";
      return { cells: [`${index + 1}. ${item.name}`, purchase, repair, value, euroDe(damageItemAmount(item))], ...(detail ? { detail } : {}) };
    }),
  );
  kit.totals([
    ...(assessment.liabilityLimit !== null ? [{ label: "Haftungshöchstbetrag", value: euroDe(assessment.liabilityLimit) }] : []),
    ...(assessment.claimable !== null && items.length ? [{ label: "Erstattungsfähig (Haftung)", value: euroDe(assessment.claimable) }] : []),
    { label: "Summe der Forderung", value: euroDe(items.length ? assessment.itemsTotal : Number(claim.claimedAmount ?? 0)), strong: true },
  ]);

  section("Regulierung");
  kit.rows([
    ["Bearbeitungsstand", STATUS[claim.status] ?? claim.status],
    ["Lösung", SOLUTION[claim.solution ?? "none"] ?? ""],
    ["Anerkannter Betrag", claim.approvedAmount ? euroDe(claim.approvedAmount) : ""],
    ["Selbstbeteiligung", euroOr(payout.deductible)],
    ["Zahlung Versicherer", [euroOr(payout.insurerPaid), payout.insurerPaidOn ? `am ${dayDe(payout.insurerPaidOn)}` : ""].filter(Boolean).join(" ")],
    ["Zahlung an Anspruchsteller", [euroOr(payout.companyPaid), payout.customerPaidOn ? `am ${dayDe(payout.customerPaidOn)}` : ""].filter(Boolean).join(" ")],
    ["Zahlungsweg", payout.method ?? ""],
  ]);

  section("Anlagen");
  const uploadedBy = new Map<string, string[]>();
  for (const file of files) uploadedBy.set(file.category, [...(uploadedBy.get(file.category) ?? []), file.name]);
  if (reportedPhotos) uploadedBy.set("photos", [...(uploadedBy.get("photos") ?? []), `${reportedPhotos} ${reportedPhotos === 1 ? "Foto" : "Fotos"} aus der Schadenmeldung`]);
  const shownDocs = DAMAGE_DOCUMENT_KEYS.filter((key) => assessment.required.includes(key) || uploadedBy.has(key) || caseFile.documents?.[key]);
  for (const key of shownDocs) {
    const names = uploadedBy.get(key) ?? [];
    const present = names.length > 0 || caseFile.documents?.[key] === true;
    const note = names.length ? names.join(", ") : present ? "liegt vor" : "fehlt noch";
    doc.font("R").fontSize(8.5);
    const height = Math.max(doc.heightOfString(note, { width: width - 214 }), 12);
    kit.ensure(height + 8);
    const y = doc.y;
    doc.circle(left + 6, y + 5.5, 6).fill(present ? "#e9f4ec" : kitColors.redSoft);
    doc.font("B").fontSize(8).fillColor(present ? "#2f7a4f" : kitColors.red).text(present ? check : "–", left, y + 1.5, { width: 12, align: "center" });
    doc.font("R").fontSize(9.5).fillColor(kitColors.ink).text(DOCUMENT_LABEL[key], left + 20, y, { width: 180 });
    doc.font("R").fontSize(8.5).fillColor(present ? kitColors.muted : kitColors.red).text(note, left + 214, y + 1, { width: width - 214 });
    doc.y = Math.max(doc.y, y + 12) + 6;
  }

  doc.y += 6;
  kit.paragraph("Die Angaben wurden nach bestem Wissen gemacht. Diese Schadenanzeige stellt kein Anerkenntnis einer Haftung dar.", { muted: true, size: 8.5 });
  kit.signatures("Ort, Datum", `Unterschrift ${sellerName}`);

  const photos = files.filter((file) => file.data && (file.contentType === "image/jpeg" || file.contentType === "image/png")).slice(0, 12);
  if (photos.length) {
    doc.addPage();
    kit.section("Fotodokumentation");
    const boxH = 290;
    photos.forEach((photo, index) => {
      kit.ensure(boxH + 26);
      const y = doc.y;
      doc.roundedRect(left, y, width, boxH, 6).fill(kitColors.panel);
      try {
        doc.image(photo.data!, left + 8, y + 8, { fit: [width - 16, boxH - 16], align: "center", valign: "center" });
      } catch {
        doc.font("R").fontSize(9).fillColor(kitColors.muted).text("Bild konnte nicht eingebettet werden.", left + 12, y + 12, { width: width - 24 });
      }
      doc.font("R").fontSize(8).fillColor(kitColors.muted).text(`Foto ${index + 1}: ${photo.name} · ${photo.createdAt.toLocaleDateString("de-DE", { timeZone: "Europe/Berlin" })}`, left, y + boxH + 5, { width: right - left });
      doc.y = y + boxH + 22;
    });
  }

  return kit.end();
}
