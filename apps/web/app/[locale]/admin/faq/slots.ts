import { LOCALES } from "@/lib/i18n/config";
import type { Content } from "../inhalte/_lib/cms";

// Public categories use readItems' default. Extra questions have their own limit in extraQuestions.
export const MAX_CUSTOM_CATEGORIES = 24;
export const MAX_EXTRA_QUESTIONS = 60;

/** The public FAQ falls back per row, so consecutive questions may be in different languages. */
export function countIn(c: Pick<Content, "value">, section: string, prefix: string, fields: string[]): number {
  let n = 0;
  while (n < MAX_EXTRA_QUESTIONS && LOCALES.some((loc) => fields.some((field) => c.value(section, `${prefix}.${n + 1}.${field}`, loc).trim()))) n += 1;
  return n;
}
