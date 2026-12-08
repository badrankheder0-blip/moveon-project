import { defineText } from "@/lib/admin/text";

export const PRICE_GROUPS = ["workers", "vehicles", "assembly", "fees", "other"] as const;
export const PRICE_UNITS = ["fixed", "hour", "hour_person", "day", "km", "m3", "m2", "piece", "floor", "percent"] as const;

export type PriceGroup = (typeof PRICE_GROUPS)[number];
export type PriceUnit = (typeof PRICE_UNITS)[number];

export interface PriceItem {
  id: string;
  service: string;
  group: PriceGroup;
  name: string;
  amount: string;
  unit: PriceUnit;
  note: string | null;
  isActive: boolean;
  sortOrder: number;
}

export function defaultUnit(group: PriceGroup): PriceUnit {
  if (group === "workers") return "hour_person";
  if (group === "vehicles") return "hour";
  if (group === "assembly") return "piece";
  return "fixed";
}

export const PRICE_TEXT = defineText({
  pg_workers: { de: "Personal", en: "Workers", ar: "العمال", tr: "Personel" },
  pg_vehicles: { de: "Fahrzeuge", en: "Vehicles", ar: "الشاحنات والسيارات", tr: "Araçlar" },
  pg_assembly: { de: "Ab- & Aufbau", en: "Dismantling & assembly", ar: "الفك والتركيب", tr: "Söküm ve montaj" },
  pg_fees: { de: "Zusatzgebühren", en: "Extra fees", ar: "الرسوم الإضافية", tr: "Ek ücretler" },
  pg_other: { de: "Weitere Preise", en: "Other prices", ar: "أسعار أخرى", tr: "Diğer fiyatlar" },
  pu_fixed: { de: "pauschal", en: "flat", ar: "مبلغ ثابت", tr: "sabit" },
  pu_hour: { de: "pro Stunde", en: "per hour", ar: "بالساعة", tr: "saat başı" },
  pu_hour_person: { de: "pro Person und Stunde", en: "per person and hour", ar: "لكل عامل بالساعة", tr: "kişi ve saat başı" },
  pu_day: { de: "pro Tag", en: "per day", ar: "باليوم", tr: "gün başı" },
  pu_km: { de: "pro km", en: "per km", ar: "لكل كم", tr: "km başı" },
  pu_m3: { de: "pro m³", en: "per m³", ar: "لكل م³", tr: "m³ başı" },
  pu_m2: { de: "pro m²", en: "per m²", ar: "لكل م²", tr: "m² başı" },
  pu_piece: { de: "pro Stück", en: "per piece", ar: "للقطعة", tr: "parça başı" },
  pu_floor: { de: "pro Etage", en: "per floor", ar: "لكل طابق", tr: "kat başı" },
  pu_percent: { de: "Prozent", en: "percent", ar: "نسبة ٪", tr: "yüzde" },
});
