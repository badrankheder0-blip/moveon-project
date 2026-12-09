import { COUNTRY_CODES, INSURANCE_LIST_DEFS, INSURANCE_SECTIONS } from "./fields.js";
import {
  INSURANCE_LISTS,
  INSURANCE_PRODUCTS,
  INSURANCE_SECTION_IDS,
  type Answers,
  type ApplicationState,
  type Assessment,
  type Cond,
  type FieldValue,
  type FileMark,
  type GroupValue,
  type InsuranceField,
  type InsuranceIssue,
  type InsuranceList,
  type InsuranceListKey,
  type InsuranceOption,
  type InsurancePart,
  type InsuranceProduct,
  type InsuranceSection,
  type InsuranceSectionId,
  type Lists,
  type ListRow,
  type PartType,
  type PartValue,
  type SectionProgress,
} from "./types.js";

export function emptyLists(): Lists {
  return { branches: [], warehouses: [], vehicles: [], locations: [], prior_insurance: [], claims: [] };
}

export function isGroup(value: FieldValue | undefined): value is GroupValue {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

export function textOf(value: FieldValue | PartValue | undefined): string {
  return typeof value === "string" ? value : "";
}

export function listOf(value: FieldValue | PartValue | undefined): readonly string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];
}

export function partOf(value: FieldValue | undefined, part: string): PartValue | undefined {
  return isGroup(value) ? value[part] : undefined;
}

export function answerOf(value: FieldValue | undefined): string {
  return textOf(partOf(value, "answer"));
}

const isYes = (value: FieldValue | PartValue | undefined) => value === "yes" || value === true || (isGroup(value as FieldValue) && answerOf(value as FieldValue) === "yes");

export function selectedProducts(answers: Answers): InsuranceProduct[] {
  const chosen = listOf(answers.products);
  return INSURANCE_PRODUCTS.filter((product) => chosen.includes(product));
}

export const listDef = (key: InsuranceListKey): InsuranceList => INSURANCE_LIST_DEFS[key];

export function rowsOf(state: ApplicationState, key: InsuranceListKey, products: readonly InsuranceProduct[] = selectedProducts(state.answers)): readonly ListRow[] {
  const rows = state.lists[key] ?? [];
  if (!listDef(key).byProduct) return rows;
  return products.map((product) => rows.find((row) => textOf(row.data.product) === product) ?? { id: `product:${product}`, data: { product } });
}

export interface Ctx {
  state: ApplicationState;
  products: readonly InsuranceProduct[];
  row?: { list: InsuranceList; id: string; data: Answers };
}

export function contextOf(state: ApplicationState): Ctx {
  return { state, products: selectedProducts(state.answers) };
}

export function rowContext(ctx: Ctx, list: InsuranceList, row: ListRow): Ctx {
  return { ...ctx, row: { list, id: row.id, data: row.data } };
}

function valueOf(ctx: Ctx, key: string): FieldValue | undefined {
  if (ctx.row && ctx.row.list.fields.some((field) => field.key === key)) return ctx.row.data[key];
  return ctx.state.answers[key];
}

function pick(ctx: Ctx, key: string, part?: string): FieldValue | PartValue | undefined {
  const value = valueOf(ctx, key);
  if (part) return partOf(value, part);
  return isGroup(value) && "answer" in value ? value.answer : value;
}

export function evalCond(cond: Cond, ctx: Ctx): boolean {
  if ("all" in cond) return cond.all.every((inner) => evalCond(inner, ctx));
  if ("any" in cond) return cond.any.some((inner) => evalCond(inner, ctx));
  if ("product" in cond) return cond.product.some((product) => ctx.products.includes(product));
  if ("list" in cond) {
    const rows = rowsOf(ctx.state, cond.list, ctx.products);
    if ("gte" in cond) return rows.length >= cond.gte;
    return rows.some((row) => isYes(row.data[cond.anyYes]));
  }
  const value = pick(ctx, cond.field, cond.part);
  if ("eq" in cond) {
    const wanted: readonly string[] = typeof cond.eq === "string" ? [cond.eq] : cond.eq;
    return typeof value === "string" && wanted.includes(value);
  }
  if ("yes" in cond) return isYes(value);
  if ("has" in cond) return listOf(value).some((item) => cond.has.includes(item));
  const number = Number.parseFloat(textOf(value));
  return Number.isFinite(number) && number > cond.gt;
}

export function sectionVisible(section: InsuranceSection, ctx: Ctx): boolean {
  return !section.show || evalCond(section.show, ctx);
}

export function fieldVisible(field: InsuranceField, ctx: Ctx): boolean {
  return !field.show || evalCond(field.show, ctx);
}

export function productApplies(field: InsuranceField, ctx: Ctx): boolean {
  return !field.products || field.products.some((product) => ctx.products.includes(product));
}

export function fieldRequired(field: InsuranceField, ctx: Ctx): boolean {
  if (field.required === "optional" || !productApplies(field, ctx)) return false;
  if (field.required === "yes") return true;
  return evalCond(field.required.when, ctx);
}

export function partVisible(part: InsurancePart, group: FieldValue | undefined): boolean {
  if (!part.showWhen) return true;
  const value = partOf(group, part.showWhen.part);
  if (part.showWhen.eq) return typeof value === "string" && part.showWhen.eq.includes(value);
  if (part.showWhen.has) return listOf(value).some((item) => part.showWhen!.has!.includes(item));
  if (part.showWhen.not) return typeof value === "string" && value !== "" && !part.showWhen.not.includes(value);
  return true;
}

export function detailsShown(field: InsuranceField, value: FieldValue | undefined): boolean {
  return field.type !== "yesno" || answerOf(value) === "yes";
}

export function splitOptions(field: InsuranceField, ctx: Ctx): readonly InsuranceOption[] {
  if (!field.optionsFrom) return field.options ?? [];
  const source = findField(field.optionsFrom);
  const chosen = listOf(valueOf(ctx, field.optionsFrom));
  return (source?.options ?? []).filter((option) => chosen.includes(option.key));
}

const FIELD_INDEX = new Map<string, InsuranceField>();
const SECTION_OF = new Map<string, InsuranceSectionId>();
for (const section of INSURANCE_SECTIONS) {
  for (const field of section.fields) {
    FIELD_INDEX.set(field.key, field);
    SECTION_OF.set(field.key, section.id);
  }
}

export function findField(key: string): InsuranceField | undefined {
  return FIELD_INDEX.get(key);
}

export function sectionOfField(key: string): InsuranceSectionId | undefined {
  return SECTION_OF.get(key);
}

export const fileKey = (field: string, part?: string) => (part ? `${field}.${part}` : field);

export function fileCount(files: readonly FileMark[], field: string, row: string | null): number {
  return files.filter((file) => file.field === field && file.row === row).length;
}

export function parseEuro(input: string): string | null {
  const raw = input.replace(/[€\s ]/g, "");
  if (!raw) return "";
  let plain = raw;
  if (raw.includes(",")) plain = raw.replace(/\./g, "").replace(",", ".");
  else if (/^\d{1,3}(\.\d{3})+$/.test(raw)) plain = raw.replace(/\./g, "");
  if (!/^\d{1,12}(\.\d{1,2})?$/.test(plain)) return null;
  return Number(plain).toFixed(2);
}

const EURO = new Intl.NumberFormat("de-DE", { style: "currency", currency: "EUR" });
const DECIMAL = new Intl.NumberFormat("de-DE", { maximumFractionDigits: 2 });

export function formatEuro(value: string | number): string {
  const number = typeof value === "number" ? value : Number.parseFloat(value);
  return Number.isFinite(number) ? EURO.format(number) : "";
}

export function parseDecimal(input: string): string | null {
  const raw = input.replace(/[%\s ]/g, "");
  if (!raw) return "";
  const plain = raw.replace(",", ".");
  if (!/^\d{1,12}(\.\d{1,2})?$/.test(plain)) return null;
  return String(Number(plain));
}

export function formatDecimal(value: string): string {
  const number = Number.parseFloat(value);
  return Number.isFinite(number) ? DECIMAL.format(number) : value;
}

export function parseDateDE(input: string): string | null {
  const raw = input.trim();
  if (!raw) return "";
  const match = /^(\d{1,2})\.(\d{1,2})\.(\d{4})$/.exec(raw);
  if (!match) return null;
  const iso = `${match[3]}-${match[2]!.padStart(2, "0")}-${match[1]!.padStart(2, "0")}`;
  return isIsoDate(iso) ? iso : null;
}

export function formatDateDE(iso: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  return match ? `${match[3]}.${match[2]}.${match[1]}` : iso;
}

function isIsoDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

export const normalizeIban = (value: string) => value.replace(/\s+/g, "").toUpperCase();

export function formatIban(value: string): string {
  return normalizeIban(value).replace(/(.{4})/g, "$1 ").trim();
}

export function isValidIban(value: string): boolean {
  const iban = normalizeIban(value);
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$/.test(iban)) return false;
  const moved = iban.slice(4) + iban.slice(0, 4);
  let rest = 0;
  for (const char of moved) {
    const digits = /[A-Z]/.test(char) ? String(char.charCodeAt(0) - 55) : char;
    for (const digit of digits) rest = (rest * 10 + Number(digit)) % 97;
  }
  return rest === 1;
}

export function formatOk(type: PartType, value: PartValue, options?: readonly InsuranceOption[]): boolean {
  if (type === "checkbox" || type === "files") return true;
  if (type === "multiselect") {
    const items = listOf(value);
    if (!options) return true;
    if (!items.every((item) => options.some((option) => option.key === item))) return false;
    const exclusive = items.filter((item) => options.find((option) => option.key === item)?.exclusive);
    return exclusive.length === 0 || items.length === 1;
  }
  const text = textOf(value).trim();
  if (!text) return true;
  switch (type) {
    case "number":
      return /^\d{1,9}$/.test(text);
    case "year":
      return /^(19|20)\d{2}$/.test(text);
    case "eur":
      return /^\d{1,12}(\.\d{1,2})?$/.test(text);
    case "percent":
      return /^\d{1,3}(\.\d{1,2})?$/.test(text) && Number(text) <= 100;
    case "date":
      return isIsoDate(text);
    case "email":
      return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(text);
    case "phone":
      return /^\+?[\d\s()/.-]{6,30}$/.test(text) && (text.match(/\d/g)?.length ?? 0) >= 6;
    case "url":
      return /^(https?:\/\/)?([\w-]+\.)+[a-z]{2,}(\/\S*)?$/i.test(text);
    case "zip":
      return /^\d{5}$/.test(text);
    case "iban":
      return isValidIban(text);
    case "country":
      return COUNTRY_CODES.includes(text);
    case "select":
    case "yesno":
      return options ? options.some((option) => option.key === text) : type === "yesno" ? text === "yes" || text === "no" : true;
    default:
      return text.length <= 5000;
  }
}

function filled(type: PartType, value: PartValue | undefined, files: number): boolean {
  if (type === "files") return files > 0;
  if (type === "checkbox") return value === true;
  if (type === "multiselect") return listOf(value).length > 0;
  return textOf(value).trim() !== "";
}

interface Tally {
  issues: InsuranceIssue[];
  required: number;
  missing: number;
}

interface Where {
  section: InsuranceSectionId;
  list?: InsuranceListKey;
  row?: string;
}

function issue(tally: Tally, where: Where, field: string, code: InsuranceIssue["code"], part?: string) {
  tally.issues.push({ section: where.section, field, code, ...(where.list ? { list: where.list } : {}), ...(where.row ? { row: where.row } : {}), ...(part ? { part } : {}) });
  if (code === "required" || code === "rows") tally.missing += 1;
}

function checkValue(tally: Tally, where: Where, field: string, part: string | undefined, type: PartType, value: PartValue | undefined, required: boolean, files: number, options?: readonly InsuranceOption[]) {
  const has = filled(type, value, files);
  if (required) tally.required += 1;
  if (!has) {
    if (required) issue(tally, where, field, "required", part);
    return;
  }
  if (value !== undefined && !formatOk(type, value, options)) issue(tally, where, field, "format", part);
}

function checkField(tally: Tally, where: Where, field: InsuranceField, ctx: Ctx) {
  if (!fieldVisible(field, ctx)) return;
  const required = fieldRequired(field, ctx);
  const value = valueOf(ctx, field.key);
  const row = ctx.row?.id ?? null;
  const files = ctx.state.files;

  switch (field.type) {
    case "summary":
    case "generated":
      return;
    case "list": {
      if (!field.list) return;
      const list = listDef(field.list);
      const rows = rowsOf(ctx.state, field.list, ctx.products);
      if (required) tally.required += 1;
      if (required && rows.length === 0) issue(tally, where, field.key, "rows");
      for (const item of rows) {
        const inner = rowContext(ctx, list, item);
        for (const child of list.fields) {
          if (child.key === "product" && list.byProduct) continue;
          checkField(tally, { section: where.section, list: list.key, row: item.id }, child, inner);
        }
      }
      return;
    }
    case "yesno": {
      checkValue(tally, where, field.key, undefined, "yesno", answerOf(value) || undefined, required, 0);
      if (answerOf(value) !== "yes") return;
      for (const part of field.parts ?? []) {
        if (!partVisible(part, value)) continue;
        checkValue(tally, where, field.key, part.key, part.type, partOf(value, part.key), !part.optional, fileCount(files, fileKey(field.key, part.key), row), part.options);
      }
      return;
    }
    case "group":
    case "signature": {
      const parts = field.parts ?? [];
      if (field.oneOf) {
        const any = parts.some((part) => filled(part.type, partOf(value, part.key), fileCount(files, fileKey(field.key, part.key), row)));
        if (required) tally.required += 1;
        if (required && !any) issue(tally, where, field.key, "required");
        return;
      }
      for (const part of parts) {
        if (!partVisible(part, value)) continue;
        checkValue(tally, where, field.key, part.key, part.type, partOf(value, part.key), required && !part.optional, fileCount(files, fileKey(field.key, part.key), row), part.options);
      }
      return;
    }
    case "split": {
      const options = splitOptions(field, ctx);
      const unit: PartType = field.unit ?? "percent";
      let total = 0;
      let complete = options.length > 0;
      for (const option of options) {
        const part = partOf(value, option.key);
        checkValue(tally, where, field.key, option.key, unit, part, required, 0);
        const number = Number.parseFloat(textOf(part));
        if (Number.isFinite(number)) total += number;
        else complete = false;
      }
      if (field.total100 && options.length && (complete || total > 0) && Math.abs(total - 100) > 0.001) issue(tally, where, field.key, "total");
      return;
    }
    default:
      checkValue(tally, where, field.key, undefined, field.type, isGroup(value) ? undefined : (value ?? undefined), required, fileCount(files, field.key, row), field.options);
  }
}

export function assess(state: ApplicationState): Assessment {
  const ctx = contextOf(state);
  const sections = {} as Record<InsuranceSectionId, SectionProgress>;
  const all: InsuranceIssue[] = [];
  let required = 0;
  let missing = 0;
  for (const id of INSURANCE_SECTION_IDS) sections[id] = { visible: false, required: 0, missing: 0, issues: 0 };
  for (const section of INSURANCE_SECTIONS) {
    const visible = sectionVisible(section, ctx);
    const tally: Tally = { issues: [], required: 0, missing: 0 };
    if (visible) for (const field of section.fields) checkField(tally, { section: section.id }, field, ctx);
    sections[section.id] = { visible, required: tally.required, missing: tally.missing, issues: tally.issues.length };
    all.push(...tally.issues);
    required += tally.required;
    missing += tally.missing;
  }
  return { issues: all, sections, required, missing };
}

export interface ClaimYear {
  year: string;
  count: number;
  paid: number;
  reserve: number;
}

export function claimsSummary(rows: readonly ListRow[]): ClaimYear[] {
  const years = new Map<string, ClaimYear>();
  for (const row of rows) {
    const year = textOf(row.data.year).trim();
    if (!year) continue;
    const entry = years.get(year) ?? { year, count: 0, paid: 0, reserve: 0 };
    entry.count += 1;
    entry.paid += Number.parseFloat(textOf(row.data.paid)) || 0;
    entry.reserve += Number.parseFloat(textOf(row.data.reserve)) || 0;
    years.set(year, entry);
  }
  return [...years.values()].sort((a, b) => b.year.localeCompare(a.year));
}

const ALLOWED_TOP = new Set<string>();
for (const section of INSURANCE_SECTIONS) for (const field of section.fields) if (field.type !== "list" && field.type !== "summary" && field.type !== "generated") ALLOWED_TOP.add(field.key);

function cleanValue(value: unknown): FieldValue | undefined {
  if (value === null) return null;
  if (typeof value === "string") return value.slice(0, 5000);
  if (typeof value === "boolean") return value;
  if (Array.isArray(value)) return value.filter((item): item is string => typeof item === "string").slice(0, 100).map((item) => item.slice(0, 200));
  if (typeof value === "object") {
    const out: Record<string, PartValue> = {};
    for (const [key, inner] of Object.entries(value as Record<string, unknown>).slice(0, 60)) {
      if (typeof inner === "string") out[key.slice(0, 60)] = inner.slice(0, 5000);
      else if (typeof inner === "boolean") out[key.slice(0, 60)] = inner;
      else if (Array.isArray(inner)) out[key.slice(0, 60)] = inner.filter((item): item is string => typeof item === "string").slice(0, 100).map((item) => item.slice(0, 200));
    }
    return out;
  }
  return undefined;
}

export function cleanAnswers(raw: Record<string, unknown>): Answers {
  const out: Record<string, FieldValue> = {};
  for (const [key, value] of Object.entries(raw)) {
    if (!ALLOWED_TOP.has(key)) continue;
    const clean = cleanValue(value);
    if (clean !== undefined) out[key] = clean;
  }
  return out;
}

export function cleanRowData(list: InsuranceListKey, raw: Record<string, unknown>): Answers {
  const keys = new Set(listDef(list).fields.map((field) => field.key));
  const out: Record<string, FieldValue> = {};
  for (const [key, value] of Object.entries(raw)) {
    if (!keys.has(key)) continue;
    const clean = cleanValue(value);
    if (clean !== undefined) out[key] = clean;
  }
  return out;
}

export function isInsuranceList(value: string): value is InsuranceListKey {
  return (INSURANCE_LISTS as readonly string[]).includes(value);
}

export function knownFileField(field: string, list: InsuranceListKey | null): boolean {
  const pool: readonly InsuranceField[] = list ? listDef(list).fields : INSURANCE_SECTIONS.flatMap((section) => section.fields);
  const [base, part] = field.split(".");
  const def = pool.find((item) => item.key === base) ?? (list ? undefined : pool.find((item) => item.key === field));
  if (!def) return false;
  if (!part) return def.type === "files";
  return (def.parts ?? []).some((item) => item.key === part && item.type === "files");
}
