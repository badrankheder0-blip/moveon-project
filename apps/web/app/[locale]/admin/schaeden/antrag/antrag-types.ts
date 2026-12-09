import { insurance } from "@mon/core";

export type ListKey = insurance.InsuranceListKey;
export type Answers = Record<string, insurance.FieldValue>;
export type Lists = Record<ListKey, insurance.ListRow[]>;
export type AppStatus = insurance.InsuranceApplicationStatus;

export interface FileRef {
  id: string;
  field: string;
  row: string | null;
  name: string;
  contentType: string;
  bytes: number;
  uploaderName: string;
  createdAt: string;
}

export interface Progress {
  required: number;
  missing: number;
  issues: number;
}

export interface Application {
  id: string;
  number: string;
  status: AppStatus;
  companyName: string;
  products: string[];
  answers: Answers;
  lists: Lists;
  files: FileRef[];
  progress: Progress;
  createdByName: string | null;
  submittedAt: string | null;
  decidedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ApplicationSummary {
  id: string;
  number: string;
  status: AppStatus;
  companyName: string;
  products: string[];
  progress: Progress;
  startDate: string | null;
  createdByName: string | null;
  submittedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface Draft {
  answers: Answers;
  lists: Lists;
}

export const applicationsKey = ["admin", "insurance-applications"] as const;
export const applicationKey = (id: string) => [...applicationsKey, id] as const;

export const STATUS_COLOURS: Record<AppStatus, [string, string]> = {
  draft: ["#f3f4f1", "#4a514d"],
  submitted: ["#eef2fb", "#3d5a99"],
  accepted: ["#edf5ed", "#2f7a4f"],
  declined: ["#fff1f3", "#b7122b"],
};

export const FILE_ACCEPT = ".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png";
export const FILE_MAX_BYTES = 15 * 1024 * 1024;

export function isAllowedFile(file: File): boolean {
  return /\.(pdf|jpe?g|png)$/i.test(file.name) || ["application/pdf", "image/jpeg", "image/png"].includes(file.type);
}

export function emptyDraft(): Draft {
  return { answers: {}, lists: { branches: [], warehouses: [], vehicles: [], locations: [], prior_insurance: [], claims: [] } };
}

export function draftOf(application: Application): Draft {
  const lists = emptyDraft().lists;
  for (const key of insurance.INSURANCE_LISTS) lists[key] = [...(application.lists[key] ?? [])];
  return { answers: { ...application.answers }, lists };
}

export const issueKey = (list: ListKey | null | undefined, row: string | null | undefined, field: string) => `${list ?? ""}|${row ?? ""}|${field}`;

export const newRowId = () => crypto.randomUUID();

export function syncPriorRows(draft: Draft): Draft {
  const products = insurance.selectedProducts(draft.answers);
  const rows = draft.lists.prior_insurance;
  const missing = products.filter((product) => !rows.some((row) => insurance.textOf(row.data.product) === product));
  if (!missing.length) return draft;
  return { ...draft, lists: { ...draft.lists, prior_insurance: [...rows, ...missing.map((product) => ({ id: newRowId(), data: { product } }))] } };
}

export function sizeText(bytes: number): string {
  return bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;
}
