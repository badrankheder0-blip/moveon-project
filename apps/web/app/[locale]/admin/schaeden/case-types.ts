import type { DamageAssessment, DamageDocument } from "@mon/core";

export type Status = "reported" | "checking" | "insurer" | "resolved" | "rejected";
export type Source = "customer" | "crew" | "team";
export type Solution = "none" | "repair" | "compensation" | "replacement";
export type Kind = "cargo" | "building" | "vehicle" | "person" | "other";
export type InsuranceType = "carrier_liability" | "business_liability" | "transport" | "vehicle" | "other";
export type Phase = "packing" | "loading" | "transport" | "unloading" | "assembly" | "storage" | "other";
export type NoticeForm = "delivery_receipt" | "written" | "email" | "phone" | "in_person";
export type LiabilityBasis = "hgb" | "extended" | "other";

export interface CaseItem {
  id: string;
  name: string;
  makeModel?: string;
  purchaseYear?: string;
  purchasePrice?: number | null;
  damage?: string;
  repairable?: boolean | null;
  repairCost?: number | null;
  replacementValue?: number | null;
  currentValue?: number | null;
  claimed?: number | null;
}

export interface CaseFile {
  kind?: Kind;
  insurer?: { name?: string; insuranceType?: InsuranceType; policyNumber?: string; claimNumber?: string; broker?: string; contact?: string; email?: string; phone?: string; reportedOn?: string };
  contract?: { volumeM3?: number | null; liabilityBasis?: LiabilityBasis; extendedSum?: number | null; moveDate?: string; deliveredOn?: string; loadingAddress?: string; unloadingAddress?: string };
  incident?: {
    date?: string;
    time?: string;
    place?: string;
    phase?: Phase;
    howItHappened?: string;
    discoveredOn?: string;
    visible?: boolean | null;
    noticeOn?: string;
    noticeForm?: NoticeForm;
    reservationOnReceipt?: boolean | null;
    reservationText?: string;
  };
  police?: { involved?: boolean | null; station?: string; fileNumber?: string };
  witnesses?: { name: string; contact?: string }[];
  claimant?: { name?: string; address?: string; phone?: string; email?: string; iban?: string; accountHolder?: string; vatDeductible?: boolean | null };
  crew?: { names?: string; teamLead?: string; causedBy?: string; vehiclePlate?: string };
  items?: CaseItem[];
  documents?: Partial<Record<DamageDocument, boolean>>;
  payout?: { deductible?: number | null; insurerPaid?: number | null; insurerPaidOn?: string; companyPaid?: number | null; customerPaidOn?: string; method?: string };
}

export interface ClaimFile {
  id: string;
  category: DamageDocument;
  name: string;
  contentType: string;
  bytes: number;
  uploaderName: string | null;
  createdAt: string;
}

export interface Claim {
  id: string;
  caseNumber: string | null;
  orderId: string | null;
  orderReference: string | null;
  customerName: string | null;
  customerEmail: string | null;
  customerPhone: string | null;
  orderOrigin: string | null;
  orderDestination: string | null;
  orderDate: string | null;
  source: Source;
  status: Status;
  item: string;
  description: string | null;
  photos: string[];
  claimedAmount: string | null;
  approvedAmount: string | null;
  solution: Solution | null;
  notes: { at: string; text: string; by?: string }[];
  caseFile: CaseFile;
  files: ClaimFile[];
  assessment: DamageAssessment;
  createdAt: string;
}

export interface OrderHit {
  id: string;
  reference: string;
  contactName: string;
}

export const STATUSES: Status[] = ["reported", "checking", "insurer", "resolved", "rejected"];
export const SOLUTIONS: Solution[] = ["none", "repair", "compensation", "replacement"];
export const SOURCES: Source[] = ["team", "crew", "customer"];
export const KINDS: Kind[] = ["cargo", "building", "vehicle", "person", "other"];
export const INSURANCE_TYPES: InsuranceType[] = ["carrier_liability", "business_liability", "transport", "vehicle", "other"];
export const PHASES: Phase[] = ["packing", "loading", "transport", "unloading", "assembly", "storage", "other"];
export const NOTICE_FORMS: NoticeForm[] = ["delivery_receipt", "written", "email", "phone", "in_person"];
export const LIABILITY_BASES: LiabilityBasis[] = ["hgb", "extended", "other"];

export const STATUS_COLOURS: Record<Status, [string, string]> = {
  reported: ["#fbf4e4", "#5c4a00"],
  checking: ["#eef3fb", "#2d5a8c"],
  insurer: ["#f3eefb", "#5a3d8c"],
  resolved: ["#edf5ed", "#3f705a"],
  rejected: ["#f5f5f0", "#4a514d"],
};

export const CLAIM_FILE_MAX_BYTES = 15 * 1024 * 1024;
export const CLAIM_FILE_ACCEPT = "application/pdf,.pdf,.xlsx,.xls,.csv,image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp";
export const isClaimFileName = (name: string) => /\.(pdf|xlsx|xls|csv|jpe?g|png|webp)$/i.test(name);
export const isImage = (file: { contentType: string }) => file.contentType.startsWith("image/");

export const claimsKey = ["admin", "claims"] as const;
