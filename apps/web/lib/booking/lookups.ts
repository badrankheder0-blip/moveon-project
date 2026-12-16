"use client";

import { useQuery } from "@tanstack/react-query";

import { germanStateName, isGermanStateCode } from "@mon/core";

import { useApi } from "@/lib/api";
import { useI18n } from "@/lib/i18n/provider";
import { REFERENCE_POLL_MS } from "@/lib/live/config";
import type { PlanAddress } from "./plan";

/**
 * The planner's reads from the API: address lookup and the furniture catalog.
 *
 * Both go through our own endpoints. The prototype called Nominatim and the
 * OSRM demo router straight from the browser, which the geocoding service was
 * written to stop; the catalog is the one the dashboard edits and the pricing
 * engine prices, so an item the customer adds is an item the quote knows.
 */

export interface AddressCandidate extends PlanAddress {
  line1: string;
  line2: string;
  lat: number;
  lng: number;
  countryCode?: string;
  stateCode?: string;
}

export interface ServiceArea {
  kind: "custom" | "state" | "country";
  code: string | null;
  name: string;
}

export function useServiceAreaLabel(): string {
  const { sdk } = useApi();
  const { locale } = useI18n();
  const areas = useQuery({
    queryKey: ["zones", "regions"],
    queryFn: async () => (await sdk.http.get<{ areas: ServiceArea[] }>("/api/zones/regions")).areas,
    staleTime: REFERENCE_POLL_MS,
  });
  const names = (areas.data ?? []).map((area) => {
    if (area.kind === "country" && area.code) return new Intl.DisplayNames([locale], { type: "region" }).of(area.code) ?? area.name;
    if (area.code && isGermanStateCode(area.code)) return germanStateName(area.code, locale);
    return area.name;
  });
  return [...new Set(names)].join(" · ");
}

export function useZoneCheck() {
  const { sdk } = useApi();
  return async (candidate: AddressCandidate): Promise<boolean> => {
    const { zone } = await sdk.http.get<{ zone: { id: string } | null }>("/api/zones/match", {
      lat: candidate.lat.toFixed(6),
      lng: candidate.lng.toFixed(6),
      ...(candidate.postcode ? { postcode: candidate.postcode } : {}),
      ...(candidate.countryCode ? { country: candidate.countryCode } : {}),
    });
    return Boolean(zone);
  };
}

export function useAddressLookup() {
  const { sdk } = useApi();

  return {
    search: async (query: string) =>
      (await sdk.http.get<{ results: AddressCandidate[] }>("/api/geocoding/search", { q: query })).results,
    reverse: async (lat: number, lng: number) =>
      (
        await sdk.http.get<{ result: AddressCandidate }>("/api/geocoding/reverse", {
          lat: lat.toFixed(6),
          lng: lng.toFixed(6),
        })
      ).result,
  };
}

export interface CatalogEntry {
  id: string;
  category: string;
  name: string;
  /** Decimal strings, as the API returns money. Only compared with zero here. */
  assemblyPrice: string;
  disassemblyPrice: string;
  disposalPrice: string;
  volumeM3: string | null;
  /** The rooms the planner offers it in, ready to pick (room types). */
  rooms?: string[];
  /** The name in English, Arabic and Turkish; German is `name`. */
  nameI18n?: Partial<Record<string, string>>;
}

/** A catalogue name in the customer's language; German when it has none. */
export const localName = (entry: { name: string; nameI18n?: Partial<Record<string, string>> | null }, locale: string) =>
  (locale !== "de" && entry.nameI18n?.[locale]?.trim()) || entry.name;

/**
 * The catalogue's own categories, in the customer's language. A category the
 * office invented keeps the name it was given.
 */
const CATEGORY_NAMES: Record<string, Record<"en" | "ar" | "tr", string>> = {
  Wohnzimmer: { en: "Living room", ar: "غرفة المعيشة", tr: "Oturma odası" },
  Schlafzimmer: { en: "Bedroom", ar: "غرفة النوم", tr: "Yatak odası" },
  Kinderzimmer: { en: "Children's room", ar: "غرفة الأطفال", tr: "Çocuk odası" },
  Küche: { en: "Kitchen", ar: "المطبخ", tr: "Mutfak" },
  Büro: { en: "Office", ar: "المكتب", tr: "Çalışma odası" },
  Bad: { en: "Bathroom", ar: "الحمّام", tr: "Banyo" },
  Flur: { en: "Hallway", ar: "الممر", tr: "Koridor" },
  Hauswirtschaft: { en: "Household", ar: "أدوات المنزل", tr: "Ev işleri" },
  "Keller & Garage": { en: "Cellar & garage", ar: "القبو والمرآب", tr: "Bodrum ve garaj" },
  "Hobby & Sport": { en: "Hobby & sport", ar: "هوايات ورياضة", tr: "Hobi ve spor" },
  "Balkon & Garten": { en: "Balcony & garden", ar: "الشرفة والحديقة", tr: "Balkon ve bahçe" },
  Sonstiges: { en: "Other", ar: "أخرى", tr: "Diğer" },
  "Besondere Gegenstände": { en: "Special items", ar: "أغراض خاصة", tr: "Özel eşyalar" },
};

export const categoryName = (category: string, locale: string) =>
  locale === "de" ? category : CATEGORY_NAMES[category]?.[locale as "en" | "ar" | "tr"] ?? category;

export function useFurnitureCatalog() {
  const { sdk } = useApi();

  return useQuery({
    queryKey: ["catalog", "furniture", "planner"],
    queryFn: async () =>
      (await sdk.http.get<{ items: CatalogEntry[] }>("/api/catalog", { kind: "furniture" })).items,
    staleTime: REFERENCE_POLL_MS,
  });
}

/** A ready-made set of a room's furniture (Dashboard → Catalogue → Room sets). */
export interface RoomSet {
  id: string;
  room: string;
  name: string;
  nameI18n?: Partial<Record<string, string>>;
  items: { catalogId: string; count: number }[];
  sortOrder: number;
  isActive?: boolean;
}

export function useRoomSets() {
  const { sdk } = useApi();
  return useQuery({
    queryKey: ["catalog", "sets", "planner"],
    queryFn: async () => (await sdk.http.get<{ sets: RoomSet[] }>("/api/catalog/sets")).sets,
    staleTime: REFERENCE_POLL_MS,
  });
}

/** A set's name in the customer's language, German when the office gave none. */
export const setName = (set: Pick<RoomSet, "name" | "nameI18n">, locale: string) =>
  locale === "de" ? set.name : set.nameI18n?.[locale]?.trim() || set.name;

/** An item that needs extra handling on a move — a piano, a safe, a new one. */
export interface SpecialEntry {
  id: string;
  /** What a quote records it as, and what its breakdown line is built from. */
  code: string;
  name: string;
  price: string;
  nameI18n?: Partial<Record<string, string>>;
}

/**
 * The special items the office offers.
 *
 * Read from the catalogue rather than a list in the code: these are rows the
 * dashboard adds to and renames, so a piano and an item invented this morning
 * reach the planner the same way.
 */
export function useSpecialCatalog() {
  const { sdk } = useApi();

  return useQuery({
    queryKey: ["catalog", "special", "planner"],
    queryFn: async () => {
      const { items } = await sdk.http.get<{ items: (SpecialEntry & { code: string | null })[] }>("/api/catalog", { kind: "special" });
      // A row without a code cannot be quoted, so it is not offered.
      return items.filter((item): item is SpecialEntry => Boolean(item.code));
    },
    staleTime: REFERENCE_POLL_MS,
  });
}

/** Whether the catalog prices taking this item apart or putting it together. */
export const canAssemble = (entry: CatalogEntry) =>
  Number.parseFloat(entry.assemblyPrice) > 0 || Number.parseFloat(entry.disassemblyPrice) > 0;

export const entryVolume = (entry: CatalogEntry) => {
  const volume = entry.volumeM3 === null ? 0 : Number.parseFloat(entry.volumeM3);
  return Number.isFinite(volume) ? volume : 0;
};
