import type { Locale } from "../locale.js";

export type Words = Record<Locale, string>;

export const INSURANCE_PRODUCTS = ["liability", "environmental", "moving", "warehouse", "vehicles", "contents"] as const;
export type InsuranceProduct = (typeof INSURANCE_PRODUCTS)[number];

export const INSURANCE_LISTS = ["branches", "warehouses", "vehicles", "locations", "prior_insurance", "claims"] as const;
export type InsuranceListKey = (typeof INSURANCE_LISTS)[number];

export const INSURANCE_APPLICATION_STATUSES = ["draft", "submitted", "accepted", "declined"] as const;
export type InsuranceApplicationStatus = (typeof INSURANCE_APPLICATION_STATUSES)[number];

export const INSURANCE_SECTION_IDS = ["00", "01", "02", "03", "04", "05", "06", "07", "08", "09", "10", "11", "12", "13"] as const;
export type InsuranceSectionId = (typeof INSURANCE_SECTION_IDS)[number];

export type ScalarType = "text" | "longtext" | "number" | "year" | "eur" | "percent" | "date" | "email" | "phone" | "url" | "zip" | "iban" | "country";
export type PartType = ScalarType | "select" | "multiselect" | "yesno" | "checkbox" | "files";
export type FieldType = PartType | "group" | "split" | "list" | "signature" | "summary" | "generated";
export type SplitUnit = "percent" | "number" | "eur";

export interface InsuranceOption {
  key: string;
  label: Words;
  exclusive?: boolean;
}

export type Cond =
  | { field: string; part?: string; eq: string | readonly string[] }
  | { field: string; part?: string; yes: true }
  | { field: string; part?: string; has: readonly string[] }
  | { field: string; part?: string; gt: number }
  | { product: readonly InsuranceProduct[] }
  | { list: InsuranceListKey; gte: number }
  | { list: InsuranceListKey; anyYes: string }
  | { all: readonly Cond[] }
  | { any: readonly Cond[] };

export type Requirement = "yes" | "optional" | { when: Cond };

export interface PartShow {
  part: string;
  eq?: readonly string[];
  has?: readonly string[];
  not?: readonly string[];
}

export interface InsurancePart {
  key: string;
  type: PartType;
  label: Words;
  options?: readonly InsuranceOption[];
  unit?: string;
  optional?: boolean;
  showWhen?: PartShow;
}

export interface InsuranceField {
  key: string;
  type: FieldType;
  label: Words;
  german: string;
  required: Requirement;
  options?: readonly InsuranceOption[];
  optionsFrom?: string;
  unit?: SplitUnit;
  total100?: boolean;
  parts?: readonly InsurancePart[];
  list?: InsuranceListKey;
  products?: readonly InsuranceProduct[];
  show?: Cond;
  hint?: Words;
  oneOf?: boolean;
  suffix?: string;
}

export interface InsuranceList {
  key: InsuranceListKey;
  label: Words;
  german: string;
  fields: readonly InsuranceField[];
  columns: readonly string[];
  drawer: boolean;
  byProduct?: boolean;
  max: number;
}

export interface InsuranceSection {
  id: InsuranceSectionId;
  title: Words;
  german: string;
  show?: Cond;
  fields: readonly InsuranceField[];
}

export type PartValue = string | readonly string[] | boolean;
export type GroupValue = { readonly [part: string]: PartValue };
export type FieldValue = PartValue | GroupValue | null;
export type Answers = { readonly [key: string]: FieldValue };

export interface ListRow {
  id: string;
  data: Answers;
}

export type Lists = { readonly [K in InsuranceListKey]: readonly ListRow[] };

export interface FileMark {
  field: string;
  row: string | null;
}

export interface ApplicationState {
  answers: Answers;
  lists: Lists;
  files: readonly FileMark[];
}

export type IssueCode = "required" | "format" | "total" | "rows";

export interface InsuranceIssue {
  section: InsuranceSectionId;
  field: string;
  code: IssueCode;
  list?: InsuranceListKey;
  row?: string;
  part?: string;
}

export interface SectionProgress {
  visible: boolean;
  required: number;
  missing: number;
  issues: number;
}

export interface Assessment {
  issues: InsuranceIssue[];
  sections: Record<InsuranceSectionId, SectionProgress>;
  required: number;
  missing: number;
}
