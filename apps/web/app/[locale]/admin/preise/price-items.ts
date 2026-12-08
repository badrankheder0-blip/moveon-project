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
