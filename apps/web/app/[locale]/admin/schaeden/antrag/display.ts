import { insurance } from "@mon/core";

import { dateTag } from "@/lib/admin/format";
import type { Locale } from "@/lib/i18n/config";

import type { FileRef } from "./antrag-types";
import type { Tx } from "./antrag-text";

type Value = insurance.FieldValue | insurance.PartValue | undefined;

const regionNames = new Map<Locale, Intl.DisplayNames>();

function countryName(code: string, locale: Locale): string {
  let names = regionNames.get(locale);
  if (!names) regionNames.set(locale, (names = new Intl.DisplayNames([dateTag(locale)], { type: "region" })));
  return names.of(code) ?? code;
}

const optionText = (options: readonly insurance.InsuranceOption[] | undefined, key: string, locale: Locale) => options?.find((option) => option.key === key)?.label[locale] ?? key;

export function scalarText(type: insurance.PartType, value: Value, locale: Locale, tx: Tx, options?: readonly insurance.InsuranceOption[]): string {
  if (type === "checkbox") return value === true ? "✓" : "";
  if (type === "multiselect") return insurance.listOf(value).map((key) => optionText(options, key, locale)).join(locale === "ar" ? "، " : ", ");
  const text = insurance.textOf(value).trim();
  if (!text) return "";
  switch (type) {
    case "eur":
      return /^\d+(\.\d+)?$/.test(text) ? insurance.formatEuro(text) : text;
    case "percent":
      return /^\d+(\.\d+)?$/.test(text) ? `${insurance.formatDecimal(text)} %` : text;
    case "date":
      return insurance.formatDateDE(text);
    case "iban":
      return insurance.formatIban(text);
    case "country":
      return countryName(text, locale);
    case "yesno":
      return text === "yes" ? tx("yes") : text === "no" ? tx("no") : text;
    case "select":
      return optionText(options, text, locale);
    default:
      return text;
  }
}

export function filesText(files: readonly FileRef[], field: string, row: string | null): string {
  return files
    .filter((file) => file.field === field && file.row === row)
    .map((file) => file.name)
    .join(", ");
}

export function fieldText(field: insurance.InsuranceField, value: Value, locale: Locale, tx: Tx, files: readonly FileRef[], row: string | null, splitOptions?: readonly insurance.InsuranceOption[]): string {
  switch (field.type) {
    case "files":
      return filesText(files, field.key, row);
    case "yesno": {
      const answer = insurance.answerOf(value as insurance.FieldValue);
      if (!answer) return "";
      const head = answer === "yes" ? tx("yes") : tx("no");
      if (answer !== "yes") return head;
      const details = partsText(field, value, locale, tx, files, row);
      return details ? `${head} · ${details}` : head;
    }
    case "group":
    case "signature":
      return partsText(field, value, locale, tx, files, row);
    case "split":
      return (splitOptions ?? field.options ?? [])
        .map((option) => {
          const text = scalarText(field.unit === "eur" ? "eur" : field.unit === "number" ? "number" : "percent", insurance.partOf(value as insurance.FieldValue, option.key), locale, tx);
          return text ? `${option.label[locale]}: ${text}` : "";
        })
        .filter(Boolean)
        .join(" · ");
    case "list":
    case "summary":
    case "generated":
      return "";
    default:
      return scalarText(field.type, value, locale, tx, field.options);
  }
}

function partsText(field: insurance.InsuranceField, value: Value, locale: Locale, tx: Tx, files: readonly FileRef[], row: string | null): string {
  return (field.parts ?? [])
    .filter((part) => insurance.partVisible(part, value as insurance.FieldValue))
    .map((part) => {
      const text = part.type === "files" ? filesText(files, insurance.fileKey(field.key, part.key), row) : scalarText(part.type, insurance.partOf(value as insurance.FieldValue, part.key), locale, tx, part.options);
      return text ? `${part.label[locale]}: ${text}` : "";
    })
    .filter(Boolean)
    .join(" · ");
}
