"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";

import { useApi } from "@/lib/api";
import type { Locale } from "@/lib/i18n/config";

import type { Words } from "./text";

/**
 * An employee's role and status choices, kept in Settings (crew_options).
 * The built-in ones are translated here while the office has not renamed
 * them; an option the office added, or renamed, shows its label as typed.
 */
export type CrewOptionKind = "role" | "status";

export interface CrewOption {
  id: string;
  kind: CrewOptionKind;
  key: string;
  label: string | null;
  colour: string;
  builtIn: boolean;
  sortOrder: number;
  used: number;
}

const BUILT_IN: Record<string, Words> = {
  "role:team_lead": { de: "Teamleiter", en: "Team lead", ar: "قائد فريق", tr: "Ekip lideri" },
  "role:driver": { de: "Fahrer", en: "Driver", ar: "سائق", tr: "Şoför" },
  "role:mover": { de: "Umzugshelfer", en: "Mover", ar: "عامل نقل", tr: "Taşıma elemanı" },
  "role:cleaner": { de: "Reinigungskraft", en: "Cleaner", ar: "عامل تنظيف", tr: "Temizlik görevlisi" },
  "status:available": { de: "Verfügbar", en: "Available", ar: "متاح", tr: "Müsait" },
  "status:holiday": { de: "Im Urlaub", en: "On holiday", ar: "في إجازة", tr: "İzinde" },
  "status:sick": { de: "Krank", en: "Sick", ar: "مريض", tr: "Hasta" },
};

/** The prototype's pill backgrounds for the built-ins; others get a tint of their colour. */
const BUILT_IN_BG: Record<string, string> = {
  "role:team_lead": "#fff6f6",
  "role:driver": "#eef3fb",
  "role:mover": "#f5f5f0",
  "role:cleaner": "#edf5ed",
  "status:available": "#edf5ed",
  "status:holiday": "#fbf4e4",
  "status:sick": "#fff1f3",
};

export const builtInLabel = (kind: CrewOptionKind, key: string, locale: Locale) => BUILT_IN[`${kind}:${key}`]?.[locale] ?? BUILT_IN[`${kind}:${key}`]?.de;

export function optionLabel(option: Pick<CrewOption, "kind" | "key" | "label">, locale: Locale): string {
  return option.label || builtInLabel(option.kind, option.key, locale) || option.key;
}

/** [background, text] for a pill showing this option. */
export function optionPill(option: Pick<CrewOption, "kind" | "key" | "colour" | "label"> | undefined): [string, string] {
  if (!option) return ["#f5f5f0", "#4a514d"];
  const builtInBg = BUILT_IN_BG[`${option.kind}:${option.key}`];
  return [builtInBg ?? `${option.colour}1a`, option.colour];
}

export const CREW_OPTIONS_KEY = ["admin", "crew", "options"];

export function useCrewOptions(enabled = true) {
  const { sdk } = useApi();
  const client = useQueryClient();
  const query = useQuery({
    queryKey: CREW_OPTIONS_KEY,
    queryFn: () => sdk.http.get<{ options: CrewOption[] }>("/api/crew/options").then((data) => data.options),
    enabled,
  });
  const all = query.data ?? [];
  return {
    ...query,
    roles: all.filter((option) => option.kind === "role"),
    statuses: all.filter((option) => option.kind === "status"),
    refresh: () => client.invalidateQueries({ queryKey: CREW_OPTIONS_KEY }),
  };
}
