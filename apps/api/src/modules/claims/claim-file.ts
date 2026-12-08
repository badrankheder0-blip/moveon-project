import { DAMAGE_DOCUMENT_KEYS, assessDamageCase, damageItemAmount, type DamageDocument } from "@mon/core";
import type { DamageCaseFile } from "@mon/db/schema";
import { z } from "zod";

import { dayDe, euroDe, fontFiles, startPdf } from "../../lib/pdf.js";
import type { CompanyData } from "../invoices/invoice-company.js";

const text = (max: number) => z.string().trim().max(max).optional();
const day = z.union([z.literal(""), z.string().regex(/^\d{4}-\d{2}-\d{2}$/)]).optional();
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
  documents: z.record(z.enum(DAMAGE_DOCUMENT_KEYS), z.boolean()).optional(),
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

export function renderDamageReportPdf(input: DamageReportInput): Promise<Buffer> {
  const { claim, caseFile, order, company, files } = input;
  const sellerName = company.seller.name || "m.on";
  const number = claim.caseNumber ?? "";
  const { doc, done } = startPdf({ info: { Title: `Schadenanzeige ${number}`, Author: sellerName } });
  const check = fontFiles() ? "✓" : "x";

  const left = 50;
  const right = doc.page.width - 50;
  const width = right - left;
  const ink = "#252b28";
  const muted = "#737870";
  const red = "#d71635";
  const line = "#e3e5de";
  const bottom = () => doc.page.height - 70;
  const ensure = (space: number) => {
    if (doc.y + space > bottom()) {
      doc.addPage();
      doc.y = 50;
    }
  };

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

  doc.font("B").fontSize(18).fillColor(red).text(sellerName, left, 50, { width: width / 2 });
  doc.font("B").fontSize(22).fillColor(ink).text("Schadenanzeige", left, 48, { width, align: "right" });
  doc.font("R").fontSize(9.5).fillColor(muted).text(`${number ? `Schadenfall ${number} · ` : ""}Stand ${today}`, left, 76, { width, align: "right" });
  doc.moveTo(left, 98).lineTo(right, 98).lineWidth(1.2).strokeColor(red).stroke();
  doc.y = 112;

  const boxTop = doc.y;
  const facts: [string, string][] = [
    ["Versicherungsnehmer", [sellerName, company.seller.address].filter(Boolean).join(", ")],
    ["Versicherer", insurer.name ?? ""],
    ["Art der Versicherung", insurer.insuranceType ? (INSURANCE[insurer.insuranceType] ?? "") : ""],
    ["Versicherungsschein-Nr.", insurer.policyNumber ?? ""],
    ["Schaden-Nr. Versicherer", insurer.claimNumber ?? ""],
    ["Schadenart", KIND[caseFile.kind ?? "cargo"] ?? ""],
    ["Gemeldet am", dayDe(insurer.reportedOn)],
  ];
  const half = (width - 24) / 2;
  facts.forEach(([label, value], i) => {
    const col = i % 2;
    const row = Math.floor(i / 2);
    const x = left + 12 + col * (half + 12);
    const y = boxTop + 10 + row * 26;
    doc.font("R").fontSize(7.5).fillColor(muted).text(label.toUpperCase(), x, y, { width: half, characterSpacing: 0.3 });
    doc.font("B").fontSize(9.5).fillColor(ink).text(value || "—", x, y + 10, { width: half, height: 13, ellipsis: true });
  });
  const boxHeight = Math.ceil(facts.length / 2) * 26 + 14;
  doc.save().roundedRect(left, boxTop, width, boxHeight, 6).lineWidth(0.8).strokeColor(line).stroke().restore();
  doc.y = boxTop + boxHeight + 16;

  let sectionNo = 0;
  const section = (title: string) => {
    ensure(60);
    sectionNo += 1;
    doc.moveDown(0.4);
    const y = doc.y;
    doc.font("B").fontSize(11).fillColor(ink).text(`${sectionNo}. ${title}`, left, y, { width });
    doc.moveTo(left, doc.y + 3).lineTo(right, doc.y + 3).lineWidth(0.6).strokeColor(line).stroke();
    doc.y += 9;
  };
  const rows = (pairs: [string, string][]) => {
    for (const [label, value] of pairs) {
      const shown = value.trim() || "—";
      const height = Math.max(doc.font("R").fontSize(9.5).heightOfString(shown, { width: width - 170 }), 12);
      ensure(height + 6);
      const y = doc.y;
      doc.font("R").fontSize(9).fillColor(muted).text(label, left, y, { width: 160 });
      doc.font("R").fontSize(9.5).fillColor(ink).text(shown, left + 170, y, { width: width - 170 });
      doc.y = Math.max(doc.y, y + 12) + 4;
    }
  };
  const paragraph = (label: string, value: string | null | undefined) => {
    if (!value?.trim()) return;
    ensure(40);
    doc.font("R").fontSize(9).fillColor(muted).text(label, left, doc.y, { width });
    doc.moveDown(0.15);
    doc.font("R").fontSize(9.5).fillColor(ink).text(value.trim(), left, doc.y, { width });
    doc.moveDown(0.5);
  };

  section("Auftrag und Haftung");
  const basis =
    contract.liabilityBasis === "extended"
      ? "Vereinbarte Haftungserweiterung / Wertdeklaration"
      : contract.liabilityBasis === "other"
        ? "Sonstige Vereinbarung"
        : "Gesetzliche Haftung nach § 451e HGB (620 € je m³ Laderaum)";
  rows([
    ["Auftrag", order ? order.reference : "—"],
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
  rows([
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
  ]);
  paragraph("Schadenhergang", incident.howItHappened || claim.description);

  section("Polizei und Zeugen");
  rows([
    ["Polizei hinzugezogen", yesNo(police.involved)],
    ...(police.involved ? ([["Dienststelle", police.station ?? ""], ["Aktenzeichen", police.fileNumber ?? ""]] as [string, string][]) : []),
    ["Zeugen", (caseFile.witnesses ?? []).map((w) => [w.name, w.contact].filter(Boolean).join(", ")).join("\n")],
  ]);

  section("Beteiligte");
  rows([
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
  const cols = [
    { title: "Nr.", w: 26, align: "left" as const },
    { title: "Gegenstand", w: width - 26 - 78 - 78 - 78 - 80, align: "left" as const },
    { title: "Anschaffung", w: 78, align: "right" as const },
    { title: "Reparatur", w: 78, align: "right" as const },
    { title: "Zeitwert", w: 78, align: "right" as const },
    { title: "Forderung", w: 80, align: "right" as const },
  ];
  const drawHead = () => {
    ensure(30);
    let x = left;
    const y = doc.y;
    for (const col of cols) {
      doc.font("B").fontSize(8).fillColor(muted).text(col.title, x, y, { width: col.w, align: col.align });
      x += col.w;
    }
    doc.moveTo(left, y + 13).lineTo(right, y + 13).lineWidth(0.8).strokeColor(ink).stroke();
    doc.y = y + 18;
  };
  drawHead();
  const list = items.length ? items : [{ id: "1", name: claim.item, claimed: claim.claimedAmount ? Number(claim.claimedAmount) : null }];
  list.forEach((item, index) => {
    const detail = [("makeModel" in item ? item.makeModel : "") ?? "", ("damage" in item ? item.damage : "") ?? ""].filter(Boolean).join(" · ");
    const nameHeight = doc.font("R").fontSize(9).heightOfString(item.name, { width: cols[1]!.w - 6 }) + (detail ? doc.font("R").fontSize(8).heightOfString(detail, { width: cols[1]!.w - 6 }) + 2 : 0);
    const height = Math.max(nameHeight, 22);
    if (doc.y + height + 8 > bottom()) {
      doc.addPage();
      doc.y = 50;
      drawHead();
    }
    const y = doc.y;
    let x = left;
    const purchase = [("purchaseYear" in item ? item.purchaseYear : "") ?? "", "purchasePrice" in item && typeof item.purchasePrice === "number" ? euroDe(item.purchasePrice) : ""].filter(Boolean).join("\n");
    const repair = "repairable" in item ? (item.repairable === false ? "nicht möglich" : euroOr(item.repairCost)) : "";
    const value = "currentValue" in item ? euroOr(item.currentValue ?? item.replacementValue) : "";
    const cells = [String(index + 1), "", purchase, repair, value, euroDe(damageItemAmount(item))];
    cols.forEach((col, i) => {
      if (i === 1) {
        doc.font("R").fontSize(9).fillColor(ink).text(item.name, x, y, { width: col.w - 6 });
        if (detail) doc.font("R").fontSize(8).fillColor(muted).text(detail, x, doc.y + 1, { width: col.w - 6 });
      } else {
        doc.font(i === 5 ? "B" : "R").fontSize(9).fillColor(ink).text(cells[i] ?? "", x, y, { width: col.w, align: col.align });
      }
      x += col.w;
    });
    doc.y = y + height + 4;
    doc.moveTo(left, doc.y).lineTo(right, doc.y).lineWidth(0.5).strokeColor(line).stroke();
    doc.y += 5;
  });
  const sumRows: [string, string, boolean][] = [
    ["Summe der Forderung", euroDe(items.length ? assessment.itemsTotal : Number(claim.claimedAmount ?? 0)), true],
    ...(assessment.liabilityLimit !== null ? ([["Haftungshöchstbetrag", euroDe(assessment.liabilityLimit), false]] as [string, string, boolean][]) : []),
    ...(assessment.claimable !== null && items.length ? ([["Erstattungsfähig im Rahmen der Haftung", euroDe(assessment.claimable), true]] as [string, string, boolean][]) : []),
  ];
  for (const [label, value, strong] of sumRows) {
    doc.font(strong ? "B" : "R").fontSize(9.5);
    const height = Math.max(15, doc.heightOfString(label, { width: 220 }) + 4);
    ensure(height + 3);
    const y = doc.y;
    doc.fillColor(ink).text(label, left + width - 330, y, { width: 220 });
    doc.text(value, left + width - 110, y, { width: 110, align: "right" });
    doc.y = y + height;
  }

  section("Regulierung");
  rows([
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
    const height = Math.max(doc.font("R").fontSize(8.5).heightOfString(note, { width: width - 200 }), 12);
    ensure(height + 6);
    const y = doc.y;
    doc.font("B").fontSize(9.5).fillColor(present ? "#2f7a4f" : red).text(present ? check : "–", left, y, { width: 14 });
    doc.font("R").fontSize(9.5).fillColor(ink).text(DOCUMENT_LABEL[key], left + 18, y, { width: 175 });
    doc.font("R").fontSize(8.5).fillColor(muted).text(note, left + 200, y + 1, { width: width - 200 });
    doc.y = Math.max(doc.y, y + 12) + 4;
  }

  ensure(120);
  doc.moveDown(0.8);
  doc.font("R").fontSize(9).fillColor(muted).text("Die Angaben wurden nach bestem Wissen gemacht. Diese Schadenanzeige stellt kein Anerkenntnis einer Haftung dar.", left, doc.y, { width });
  doc.moveDown(2.6);
  const signY = doc.y;
  doc.moveTo(left, signY).lineTo(left + 200, signY).lineWidth(0.6).strokeColor(ink).stroke();
  doc.moveTo(right - 220, signY).lineTo(right, signY).lineWidth(0.6).strokeColor(ink).stroke();
  doc.font("R").fontSize(8.5).fillColor(muted).text("Ort, Datum", left, signY + 4, { width: 200 });
  doc.font("R").fontSize(8.5).fillColor(muted).text(`Unterschrift ${sellerName}`, right - 220, signY + 4, { width: 220 });

  const photos = files.filter((file) => file.data && (file.contentType === "image/jpeg" || file.contentType === "image/png")).slice(0, 12);
  if (photos.length) {
    doc.addPage();
    doc.font("B").fontSize(13).fillColor(ink).text("Fotodokumentation", left, 50, { width });
    doc.moveTo(left, 70).lineTo(right, 70).lineWidth(0.6).strokeColor(line).stroke();
    let y = 82;
    const boxH = 300;
    photos.forEach((photo, index) => {
      if (y + boxH + 20 > bottom()) {
        doc.addPage();
        y = 50;
      }
      try {
        doc.image(photo.data!, left, y, { fit: [width, boxH], align: "center", valign: "center" });
      } catch {
        doc.font("R").fontSize(9).fillColor(muted).text("Bild konnte nicht eingebettet werden.", left, y + 10, { width });
      }
      doc.font("R").fontSize(8.5).fillColor(muted).text(`Foto ${index + 1}: ${photo.name} · ${photo.createdAt.toLocaleDateString("de-DE", { timeZone: "Europe/Berlin" })}`, left, y + boxH + 4, { width });
      y += boxH + 26;
    });
  }

  const range = doc.bufferedPageRange();
  for (let page = range.start; page < range.start + range.count; page += 1) {
    doc.switchToPage(page);
    doc.page.margins.bottom = 0;
    const top = doc.page.height - 45;
    doc.moveTo(left, top).lineTo(right, top).lineWidth(0.6).strokeColor(line).stroke();
    doc.font("R").fontSize(7.5).fillColor(muted).text([sellerName, number ? `Schadenfall ${number}` : "", "Schadenanzeige"].filter(Boolean).join(" · "), left, top + 8, { width: width - 90 });
    doc.font("R").fontSize(7.5).fillColor(muted).text(`Seite ${page + 1} von ${range.count}`, left, top + 8, { width, align: "right" });
  }

  doc.end();
  return done;
}
