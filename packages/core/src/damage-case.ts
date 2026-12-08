export const DAMAGE_LIABILITY_PER_M3 = 620;

export const DAMAGE_DOCUMENT_KEYS = [
  "photos",
  "damage_report",
  "delivery_receipt",
  "contract",
  "inventory",
  "purchase_receipts",
  "estimate",
  "repair_invoice",
  "police_report",
  "correspondence",
  "other",
] as const;

export type DamageDocument = (typeof DAMAGE_DOCUMENT_KEYS)[number];

export type DamageNoticeStatus = "on_time" | "late" | "missing" | "unknown";

export interface DamageAssessInput {
  kind?: string | undefined;
  contract?: { volumeM3?: number | null | undefined; liabilityBasis?: string | undefined; extendedSum?: number | null | undefined; deliveredOn?: string | undefined } | undefined;
  incident?: { visible?: boolean | null | undefined; noticeOn?: string | undefined } | undefined;
  police?: { involved?: boolean | null | undefined } | undefined;
  items?: readonly { claimed?: number | null | undefined; repairable?: boolean | null | undefined; repairCost?: number | null | undefined; replacementValue?: number | null | undefined; currentValue?: number | null | undefined }[] | undefined;
  documents?: Partial<Record<string, boolean>> | undefined;
  payout?: { deductible?: number | null | undefined; insurerPaid?: number | null | undefined; companyPaid?: number | null | undefined } | undefined;
}

export interface DamageAssessment {
  liabilityLimit: number | null;
  itemsTotal: number;
  claimable: number | null;
  noticeDays: number | null;
  noticeDeadline: string | null;
  noticeStatus: DamageNoticeStatus;
  required: DamageDocument[];
  missing: DamageDocument[];
  paidTotal: number;
}

const num = (value: number | null | undefined) => (typeof value === "number" && Number.isFinite(value) ? value : 0);
const round2 = (value: number) => Math.round(value * 100) / 100;

export function damageItemAmount(item: NonNullable<DamageAssessInput["items"]>[number]): number {
  if (typeof item.claimed === "number" && Number.isFinite(item.claimed)) return item.claimed;
  if (item.repairable === true && typeof item.repairCost === "number") return item.repairCost;
  if (typeof item.currentValue === "number") return item.currentValue;
  if (typeof item.replacementValue === "number") return item.replacementValue;
  return num(item.repairCost);
}

function shiftDay(day: string, days: number): string {
  const [y, m, d] = day.split("-").map(Number);
  const date = new Date(Date.UTC(y ?? 1970, (m ?? 1) - 1, (d ?? 1) + days));
  return date.toISOString().slice(0, 10);
}

export function requiredDamageDocuments(file: DamageAssessInput): DamageDocument[] {
  const kind = file.kind ?? "cargo";
  const base: DamageDocument[] = kind === "cargo" ? ["photos", "damage_report", "delivery_receipt", "contract", "inventory", "purchase_receipts", "estimate"] : kind === "person" ? ["damage_report", "contract"] : ["photos", "damage_report", "contract", "estimate"];
  if (file.police?.involved) base.push("police_report");
  return base;
}

export function assessDamageCase(file: DamageAssessInput, uploaded: readonly string[] = []): DamageAssessment {
  const contract = file.contract ?? {};
  const volume = num(contract.volumeM3);
  const liabilityLimit =
    contract.liabilityBasis === "extended" && typeof contract.extendedSum === "number"
      ? round2(contract.extendedSum)
      : contract.liabilityBasis === "other"
        ? null
        : volume > 0
          ? round2(volume * DAMAGE_LIABILITY_PER_M3)
          : null;

  const itemsTotal = round2((file.items ?? []).reduce((sum, item) => sum + damageItemAmount(item), 0));
  const claimable = liabilityLimit === null ? null : round2(Math.min(itemsTotal, liabilityLimit));

  const visible = file.incident?.visible;
  const noticeDays = visible === true ? 1 : visible === false ? 14 : null;
  const noticeDeadline = contract.deliveredOn && noticeDays !== null ? shiftDay(contract.deliveredOn, noticeDays) : null;
  const noticeOn = file.incident?.noticeOn;
  const noticeStatus: DamageNoticeStatus = !noticeDeadline ? "unknown" : !noticeOn ? "missing" : noticeOn <= noticeDeadline ? "on_time" : "late";

  const required = requiredDamageDocuments(file);
  const have = new Set<string>([...uploaded, ...Object.entries(file.documents ?? {}).filter(([, done]) => done).map(([key]) => key)]);
  const missing = required.filter((key) => !have.has(key));

  const paidTotal = round2(num(file.payout?.insurerPaid) + num(file.payout?.companyPaid));

  return { liabilityLimit, itemsTotal, claimable, noticeDays, noticeDeadline, noticeStatus, required, missing, paidTotal };
}
