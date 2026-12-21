"use client";

import { GERMAN_STATES, SERVICE_COUNTRY_CODES, germanStateName } from "@mon/core";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";

import { AdminShell, useToast } from "@/app/components/admin/AdminShell";
import { EditorDialog, TeamsEditor } from "@/app/components/admin/crew-editors";
import { teamLabel, useFleet } from "@/app/components/admin/orders/fleet";
import { useDrafts } from "@/lib/admin/drafts";
import { defineText, useText } from "@/lib/admin/text";
import { ApiError, useApi } from "@/lib/api";
import { LOCALE_META } from "@/lib/i18n/config";
import { useI18n } from "@/lib/i18n/provider";

import { CITIES, POSTCODE_CITY, areaKm2, cityName, inside, insideBoundary, type Boundary, type Point } from "./geo";
import { loadLeaflet, type Leaflet } from "./leaflet";
import styles from "./page.module.css";
import { TownPicker, type ZonePlace } from "./TownPicker";

/**
 * Service zones, as the admin prototype draws them: a map where each area
 * the company serves is a polygon (click to place corners; drag a corner of
 * the selected zone to move it), and beside it the zones with their name,
 * colour, postcode prefixes, travel surcharge and on/off switch, a checker
 * for a city or postcode, and the coverage of the NRW cities.
 *
 * Zones are configuration: each is one draft (domain "zones", ref = its id,
 * or "new:<uuid>" for one drawn since the last publish) and the website's
 * postcode check and the planner see it after "Save & publish".
 */

const TEXT = defineText({
  znTitle: { de: "Servicegebiete", en: "Service zones", ar: "مناطق الخدمة", tr: "Hizmet bölgeleri" },
  znSub: {
    de: "Zeichnen Sie Gebiete auf der Karte ein, wählen Sie einzelne Städte oder fügen Sie ein ganzes Bundesland oder Land mit seiner offiziellen Grenze hinzu. Für jedes Gebiet legen Sie Anfahrtszuschlag, Team und Status fest.",
    en: "Draw areas on the map, pick single towns, or add a whole German state or country with its official boundary. Set a travel surcharge, team and status for each zone.",
    ar: "ارسم مناطق على الخريطة، أو اختر مدناً بعينها، أو أضف ولاية ألمانية كاملة أو دولة بحدودها الرسمية. حدّد لكل منطقة رسوم التنقل والفريق والحالة.",
    tr: "Haritada bölge çizin, tek tek şehirler seçin veya resmi sınırlarıyla bütün bir eyalet ya da ülke ekleyin. Her bölge için yol ücreti, ekip ve durumu belirleyin.",
  },
  znAddDraw: { de: "Gebiet auf der Karte zeichnen", en: "Draw an area on the map", ar: "ارسم منطقة على الخريطة", tr: "Haritada bölge çiz" },
  znAddState: { de: "Bundesland hinzufügen", en: "Add a German state", ar: "إضافة ولاية ألمانية", tr: "Alman eyaleti ekle" },
  znAddCountry: { de: "Land hinzufügen", en: "Add a country", ar: "إضافة دولة", tr: "Ülke ekle" },
  znAddTowns: { de: "Städte hinzufügen", en: "Add towns", ar: "إضافة مدن", tr: "Şehir ekle" },
  znCountry: { de: "Land", en: "Country", ar: "الدولة", tr: "Ülke" },
  znState: { de: "Bundesland", en: "State", ar: "الولاية", tr: "Eyalet" },
  znAnyState: { de: "Alle Bundesländer", en: "Any state", ar: "كل الولايات", tr: "Tüm eyaletler" },
  znTowns: { de: "Städte", en: "Towns", ar: "المدن", tr: "Şehirler" },
  znTownsHint: {
    de: "Wählen Sie eine oder mehrere Städte. Sie bilden zusammen ein Gebiet mit derselben Farbe, demselben Zuschlag und demselben Team.",
    en: "Choose one or more towns. Together they make one zone with the same colour, surcharge and team.",
    ar: "اختر مدينة أو أكثر. تشكّل المدن المختارة معاً منطقة واحدة باللون نفسه ورسوم التنقل نفسها والفريق نفسه.",
    tr: "Bir veya birden fazla şehir seçin. Birlikte aynı renk, ücret ve ekiple tek bir bölge oluştururlar.",
  },
  znCreateTowns: { de: "Gebiet aus {n} Städten anlegen", en: "Create a zone of {n} towns", ar: "إنشاء منطقة من {n} مدن", tr: "{n} şehirden bölge oluştur" },
  znCreateTown: { de: "Gebiet aus 1 Stadt anlegen", en: "Create a zone of 1 town", ar: "إنشاء منطقة من مدينة واحدة", tr: "1 şehirden bölge oluştur" },
  znTownsLoading: { de: "Grenzen werden geladen …", en: "Loading the boundaries…", ar: "جارٍ تحميل الحدود…", tr: "Sınırlar yükleniyor…" },
  znTownFailed: { de: "Die Grenze von {name} konnte nicht geladen werden.", en: "The boundary of {name} could not be loaded.", ar: "تعذّر تحميل حدود {name}.", tr: "{name} sınırı yüklenemedi." },
  znKindTowns: { de: "Städte · {name}", en: "Towns · {name}", ar: "مدن · {name}", tr: "Şehirler · {name}" },
  znLastTown: { de: "Ein Gebiet braucht mindestens eine Stadt. Löschen Sie sonst das Gebiet.", en: "A zone needs at least one town. Delete the zone instead.", ar: "المنطقة بحاجة لمدينة وحدة على الأقل. احذف المنطقة بدلاً من ذلك.", tr: "Bir bölgenin en az bir şehri olmalı. Bunun yerine bölgeyi silin." },
  znTeamsEdit: { de: "Teams bearbeiten", en: "Edit teams", ar: "تعديل الفرق", tr: "Ekipleri düzenle" },
  znTeamsTitle: { de: "Teams", en: "Teams", ar: "الفرق", tr: "Ekipler" },
  znTeamsHint: {
    de: "Hinzufügen, umbenennen, Gebiet und Farbe ändern oder löschen. Änderungen gelten sofort überall.",
    en: "Add, rename, change area and colour, or delete. Changes apply everywhere at once.",
    ar: "أضف أو غيّر الاسم أو المنطقة أو اللون أو احذف. تُطبَّق التغييرات فوراً في كل مكان.",
    tr: "Ekleyin, yeniden adlandırın, bölgeyi ve rengi değiştirin veya silin. Değişiklikler her yerde hemen geçerli olur.",
  },
  znDone: { de: "Fertig", en: "Done", ar: "تم", tr: "Tamam" },
  znPickState: { de: "Bundesland wählen …", en: "Choose a state…", ar: "اختر ولاية…", tr: "Eyalet seçin…" },
  znPickCountry: { de: "Land wählen …", en: "Choose a country…", ar: "اختر دولة…", tr: "Ülke seçin…" },
  znAdding: { de: "Offizielle Grenze wird geladen …", en: "Loading the official boundary…", ar: "جارٍ تحميل الحدود الرسمية…", tr: "Resmi sınır yükleniyor…" },
  znBoundaryFailed: { de: "Die offizielle Grenze konnte nicht geladen werden.", en: "The official boundary could not be loaded.", ar: "تعذّر تحميل الحدود الرسمية.", tr: "Resmi sınır yüklenemedi." },
  znKindState: { de: "Bundesland · {name}", en: "German state · {name}", ar: "ولاية ألمانية · {name}", tr: "Alman eyaleti · {name}" },
  znKindCountry: { de: "Land · {name}", en: "Country · {name}", ar: "دولة · {name}", tr: "Ülke · {name}" },
  znOfficial: { de: "Offizielle Grenze", en: "Official boundary", ar: "حدود رسمية", tr: "Resmi sınır" },
  znChecking: { de: "Wird geprüft …", en: "Checking…", ar: "جارٍ الفحص…", tr: "Kontrol ediliyor…" },
  znRegionHint: {
    de: "Gezeichnete Gebiete haben Vorrang, dann Städte, dann Bundesländer, dann Länder.",
    en: "Drawn areas take priority, then towns, then states, then countries.",
    ar: "المناطق المرسومة لها الأولوية، ثم المدن، ثم الولايات، ثم الدول.",
    tr: "Önce çizilen bölgeler, sonra şehirler, sonra eyaletler, sonra ülkeler geçerlidir.",
  },
  znNew: { de: "Neues Gebiet", en: "New zone", ar: "منطقة جديدة", tr: "Yeni bölge" },
  znDrawHint: {
    de: "Klicken Sie auf die Karte, um die Ecken des Gebiets zu setzen.",
    en: "Click on the map to place the corners of the zone.",
    ar: "اضغط على الخريطة لتحديد زوايا المنطقة.",
    tr: "Bölgenin köşelerini yerleştirmek için haritaya tıklayın.",
  },
  znPoints: { de: "{n} Punkte", en: "{n} points", ar: "{n, plural, zero {0 نقاط} one {نقطة واحدة} two {نقطتان} few {# نقاط} many {# نقطة} other {# نقطة}}", tr: "{n} nokta" },
  znUndo: { de: "Rückgängig", en: "Undo", ar: "تراجع", tr: "Geri al" },
  znCancel: { de: "Abbrechen", en: "Cancel", ar: "إلغاء", tr: "İptal" },
  znFinish: { de: "Gebiet speichern", en: "Save zone", ar: "حفظ المنطقة", tr: "Bölgeyi kaydet" },
  znZones: { de: "GEBIETE", en: "ZONES", ar: "المناطق", tr: "BÖLGELER" },
  znEmpty: {
    de: "Noch keine Gebiete. Klicken Sie auf „Neues Gebiet“ und zeichnen Sie es auf der Karte.",
    en: "No zones yet. Click “New zone” and draw it on the map.",
    ar: "لا توجد مناطق بعد. اضغط «منطقة جديدة» وارسمها على الخريطة.",
    tr: "Henüz bölge yok. “Yeni bölge”ye tıklayın ve haritada çizin.",
  },
  znShow: { de: "Auf der Karte zeigen", en: "Show on map", ar: "عرض على الخريطة", tr: "Haritada göster" },
  znRedraw: { de: "Neu zeichnen", en: "Redraw", ar: "إعادة الرسم", tr: "Yeniden çiz" },
  znDelete: { de: "Löschen", en: "Delete", ar: "حذف", tr: "Sil" },
  znDelAsk: { de: "Dieses Gebiet löschen?", en: "Delete this zone?", ar: "حذف هذه المنطقة؟", tr: "Bu bölge silinsin mi?" },
  znFee: { de: "Anfahrtszuschlag (€)", en: "Travel surcharge (€)", ar: "رسوم التنقل (€)", tr: "Yol ücreti (€)" },
  badPrefixes: {
    de: "Geben Sie bis zu 60 Postleitzahlpräfixe mit je 1 bis 5 Ziffern ein, z. B. 50, 51.",
    en: "Enter up to 60 postcode prefixes of 1 to 5 digits each, e.g. 50, 51.",
    ar: "أدخل حتى 60 بادئة للرموز البريدية، من رقم إلى 5 أرقام لكل منها، مثل 50، 51.",
    tr: "Her biri 1 ile 5 rakamdan oluşan en fazla 60 posta kodu öneki girin. Örneğin 50, 51.",
  },
  znPlz: { de: "Postleitzahlen (Anfang)", en: "Postcodes (first digits)", ar: "الرموز البريدية (الأرقام الأولى)", tr: "Posta kodları (ilk haneler)" },
  znOff: { de: "Aus", en: "Off", ar: "متوقفة", tr: "Kapalı" },
  znOnOff: { de: "Gebiet aktiv", en: "Zone active", ar: "المنطقة فعّالة", tr: "Bölge etkin" },
  znName: { de: "Name des Gebiets", en: "Zone name", ar: "اسم المنطقة", tr: "Bölge adı" },
  znMeta: { de: "{n} Städte · {a} km²", en: "{n} cities · {a} km²", ar: "{n} مدن · {a} km²", tr: "{n} şehir · {a} km²" },
  znTest: { de: "ADRESSE, STADT ODER PLZ PRÜFEN", en: "CHECK AN ADDRESS, CITY OR POSTCODE", ar: "فحص عنوان أو مدينة أو رمز بريدي", tr: "ADRES, ŞEHİR VEYA POSTA KODU KONTROL ET" },
  znTestPh: { de: "z. B. Bochum, 44787 oder Wien", en: "e.g. Bochum, 44787 or Vienna", ar: "مثال: Bochum أو 44787 أو Wien", tr: "örn. Bochum, 44787 veya Viyana" },
  znIn: { de: "{place} liegt in {zone}", en: "{place} is in {zone}", ar: "{place} ضمن {zone}", tr: "{place}, {zone} bölgesinde" },
  znTeam: { de: "Zuständiges Team", en: "Responsible team", ar: "الفريق المسؤول", tr: "Sorumlu ekip" },
  znNoTeam: { de: "Kein Team (nicht automatisch zuweisen)", en: "No team (don't assign automatically)", ar: "بدون فريق (دون تعيين تلقائي)", tr: "Ekip yok (otomatik atama yapma)" },
  znTeamGone: { de: "Team ausgeschaltet oder gelöscht", en: "Team switched off or deleted", ar: "الفريق معطّل أو محذوف", tr: "Ekip kapatıldı veya silindi" },
  znTeamHint: {
    de: "Neue Aufträge, deren Abholadresse in diesem Gebiet liegt, gehen automatisch nur an dieses Team.",
    en: "New orders whose pickup address lies in this zone go automatically to this team only.",
    ar: "الطلبات الجديدة التي يقع عنوان استلامها داخل هذه المنطقة تُسنَد تلقائياً إلى هذا الفريق فقط.",
    tr: "Alış adresi bu bölgede olan yeni siparişler otomatik olarak yalnızca bu ekibe gider.",
  },
  znFree: { de: "kein Zuschlag", en: "no surcharge", ar: "بدون رسوم", tr: "ek ücret yok" },
  znOutside: { de: "Außerhalb aller Gebiete", en: "Outside all zones", ar: "خارج كل المناطق", tr: "Tüm bölgelerin dışında" },
  znNotFound: {
    de: "Stadt nicht gefunden. Versuchen Sie eine größere Stadt oder eine PLZ.",
    en: "City not found. Try a larger city or a postcode.",
    ar: "لم نجد المدينة. جرّب مدينة أكبر أو رمزاً بريدياً.",
    tr: "Şehir bulunamadı. Daha büyük bir şehir veya posta kodu deneyin.",
  },
  znLookupFailed: {
    de: "Die Adresssuche antwortet gerade nicht. Bitte gleich noch einmal versuchen.",
    en: "The address search is not answering right now. Please try again in a moment.",
    ar: "البحث عن العناوين لا يستجيب الآن. جرّب مرة أخرى بعد قليل.",
    tr: "Adres araması şu anda yanıt vermiyor. Lütfen birazdan tekrar deneyin.",
  },
  znCoverage: { de: "ABDECKUNG", en: "COVERAGE", ar: "التغطية", tr: "KAPSAMA" },
  znNewName: { de: "Gebiet", en: "Zone", ar: "منطقة", tr: "Bölge" },
  edited: { de: "Nicht veröffentlicht", en: "Unpublished", ar: "لم يُنشر بعد", tr: "Yayınlanmadı" },
  badFee: { de: "Geben Sie einen Betrag wie 25 oder 25,50 ein.", en: "Enter an amount like 25 or 25.50.", ar: "أدخل مبلغاً مثل 25 أو 25.50.", tr: "25 veya 25,50 gibi bir tutar girin." },
  needName: { de: "Ein Gebiet braucht einen Namen.", en: "A zone needs a name.", ar: "المنطقة تحتاج إلى اسم.", tr: "Bölgenin bir adı olmalı." },
  moveCorner: { de: "Ziehen, um die Ecke zu verschieben", en: "Drag to move this corner", ar: "اسحب لتحريك هذه الزاوية", tr: "Köşeyi taşımak için sürükleyin" },
  mapFailed: { de: "Die Karte konnte nicht geladen werden.", en: "The map could not be loaded.", ar: "تعذّر تحميل الخريطة.", tr: "Harita yüklenemedi." },
  saveFailed: { de: "Die Änderung konnte nicht gespeichert werden.", en: "The change could not be saved.", ar: "تعذّر حفظ التغيير.", tr: "Değişiklik kaydedilemedi." },
  loadFailed: { de: "Die Gebiete konnten nicht geladen werden.", en: "The zones could not be loaded.", ar: "تعذّر تحميل المناطق.", tr: "Bölgeler yüklenemedi." },
  retry: { de: "Erneut versuchen", en: "Try again", ar: "إعادة المحاولة", tr: "Tekrar dene" },
});

type Tx = ReturnType<typeof useText<typeof TEXT>>;

/** The prototype's six zone colours. */
const SWATCHES = ["#d71635", "#ffcb08", "#252b28", "#8a8f87", "#e06a2c", "#2f7d6d"];
const PLUS = "M12 5v14M5 12h14";

type ZoneKind = "custom" | "cities" | "state" | "country";

interface ZoneValue {
  name: string;
  colour: string;
  kind?: ZoneKind;
  regionCode?: string | null;
  boundary?: Boundary | null;
  /** A zone of several towns: which ones; their boundaries make `boundary`. */
  places?: ZonePlace[];
  polygon: Point[];
  postcodePrefixes: string[];
  surcharge: string;
  /** The team responsible for the area: new orders inside it go to this team only. */
  teamId?: string | null;
  isActive: boolean;
  sortOrder: number;
}

interface Zone extends ZoneValue {
  /** The draft ref: the zone's id, or "new:<uuid>". */
  ref: string;
}

type DraftValue = ZoneValue | { deleted: true };
const isDeleted = (value: unknown): value is { deleted: true } => Boolean(value && typeof value === "object" && "deleted" in value);

const uuid = () =>
  typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : "10000000-1000-4000-8000-100000000000".replace(/[018]/g, (c) => (Number(c) ^ (Math.random() * 16) >> (Number(c) / 4)).toString(16));

const feeNumber = (fee: string) => Number.parseFloat(fee) || 0;
/** Yellow lines vanish on the map's pale tiles; the prototype darkens them. */
const ink = (colour: string) => (colour.toLowerCase() === "#ffcb08" ? "#c79a00" : colour);

/** The active zone a postcode belongs to, by longest prefix (as the API matches). */
function zoneByPostcode(zones: Zone[], postcode: string): Zone | undefined {
  let best: { zone: Zone; length: number } | undefined;
  for (const zone of zones) {
    if (!zone.isActive || kindOf(zone) !== "custom") continue;
    for (const prefix of zone.postcodePrefixes) {
      if (postcode.startsWith(prefix) && (!best || prefix.length > best.length)) best = { zone, length: prefix.length };
    }
  }
  return best?.zone;
}

const kindOf = (zone: ZoneValue): ZoneKind => zone.kind ?? "custom";
const KIND_RANK: Record<ZoneKind, number> = { custom: 0, cities: 1, state: 2, country: 3 };

function hits(zone: ZoneValue, point: Point): boolean {
  return kindOf(zone) === "custom" ? inside(point, zone.polygon) : insideBoundary(point, zone.boundary);
}

function zoneHit(zones: Zone[], point: Point, activeOnly: boolean): Zone | undefined {
  return [...zones].sort((a, b) => KIND_RANK[kindOf(a)] - KIND_RANK[kindOf(b)]).find((zone) => (!activeOnly || zone.isActive) && hits(zone, point));
}

const zoneAt = (zones: Zone[], point: Point) => zoneHit(zones, point, true);

/** A zone's surcharge as the dashboard's language writes euros ("12,50 €", "€12.50"). */
function feeText(value: number, locale: "de" | "en" | "ar" | "tr"): string {
  const tag = { de: "de-DE", en: "en-GB", tr: "tr-TR", ar: "ar-u-nu-latn" }[locale];
  return new Intl.NumberFormat(tag, { style: "currency", currency: "EUR" }).format(value);
}

function regionName(kind: ZoneKind, code: string | null | undefined, locale: "de" | "en" | "ar" | "tr"): string {
  if (!code) return "";
  // A towns zone is labelled by its state ("DE-NW") or its country ("AT").
  if (kind === "state" || (kind === "cities" && code.includes("-"))) return germanStateName(code, locale);
  return new Intl.DisplayNames([locale], { type: "region" }).of(code) ?? code;
}

interface LocatedPlace {
  text: string;
  postcode: string;
  lat: number;
  lng: number;
  countryCode: string;
  stateCode: string;
}

function zoneForPlace(zones: Zone[], place: LocatedPlace): Zone | undefined {
  const active = zones.filter((zone) => zone.isActive);
  const digits = place.postcode.replace(/\D/g, "");
  if (digits.length === 5 && place.countryCode === "DE") {
    const byCode = zoneByPostcode(zones, digits);
    if (byCode) return byCode;
  }
  const point: Point = [place.lat, place.lng];
  return (
    active.find((zone) => kindOf(zone) === "custom" && inside(point, zone.polygon)) ??
    active.find((zone) => kindOf(zone) === "cities" && insideBoundary(point, zone.boundary)) ??
    active.find((zone) => kindOf(zone) === "state" && (place.stateCode ? zone.regionCode === place.stateCode : insideBoundary(point, zone.boundary))) ??
    active.find((zone) => kindOf(zone) === "country" && (place.countryCode ? zone.regionCode === place.countryCode : insideBoundary(point, zone.boundary)))
  );
}

export default function ZonesPage() {
  const { sdk } = useApi();
  const { locale } = useI18n();
  const tx = useText(TEXT);
  const toast = useToast();
  const drafts = useDrafts("zones");
  const rtl = LOCALE_META[locale].dir === "rtl";

  const [selected, setSelected] = useState<string | null>(null);
  const [drawing, setDrawing] = useState<{ ref: string | null; pts: Point[] } | null>(null);
  const [focus, setFocus] = useState<{ ref: string; n: number } | null>(null);
  const [query, setQuery] = useState("");
  const [term, setTerm] = useState("");
  const [local, setLocal] = useState<Record<string, DraftValue>>({});
  const [menu, setMenu] = useState(false);
  const [loadingRegion, setLoadingRegion] = useState(false);
  // A new zone of towns, before it is created.
  const [towns, setTowns] = useState<{ country: string; state: string; places: ZonePlace[] }>({ country: "DE", state: "", places: [] });
  const [teamsOpen, setTeamsOpen] = useState(false);
  const menuBox = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const timer = setTimeout(() => setTerm(query.trim()), 500);
    return () => clearTimeout(timer);
  }, [query]);

  useEffect(() => {
    if (!menu) return;
    const close = (event: MouseEvent) => {
      if (!menuBox.current?.contains(event.target as Node)) setMenu(false);
    };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [menu]);

  const live = useQuery({
    queryKey: ["admin", "zones"],
    queryFn: () => sdk.http.get<{ zones: (ZoneValue & { id: string })[] }>("/api/zones"),
  });
  // The teams a zone can be handed to.
  const fleet = useFleet();

  const zones = useMemo(() => {
    const rows = live.data?.zones ?? [];
    const refs = [...new Set([...rows.map((row) => row.id), ...[...drafts.drafts.keys()].filter((ref) => ref.startsWith("new:")), ...Object.keys(local)])];
    const byId = new Map(rows.map((row) => [row.id, row]));
    const out: Zone[] = [];
    for (const ref of refs) {
      const draft = (local[ref] ?? drafts.drafts.get(ref)) as DraftValue | undefined;
      if (isDeleted(draft)) continue;
      const base = byId.get(ref);
      if (draft) out.push({ ...draft, ref });
      else if (base) {
        const { id, ...value } = base;
        out.push({ ...value, ref: id });
      }
    }
    return out.sort((a, b) => a.sortOrder - b.sortOrder);
  }, [live.data, drafts.drafts, local]);

  async function write(ref: string, value: DraftValue) {
    setLocal((current) => ({ ...current, [ref]: value }));
    try {
      await drafts.set(ref, value);
    } catch (error) {
      toast(error instanceof ApiError && error.message ? error.message : tx("saveFailed"));
    } finally {
      setLocal((current) => {
        if (current[ref] !== value) return current;
        const next = { ...current };
        delete next[ref];
        return next;
      });
    }
  }

  const update = (ref: string, patch: Partial<ZoneValue>) => {
    const zone = zones.find((entry) => entry.ref === ref);
    if (!zone) return;
    const { ref: _ref, ...value } = { ...zone, ...patch };
    void _ref;
    void write(ref, value);
  };

  function remove(zone: Zone) {
    if (!window.confirm(tx("znDelAsk"))) return;
    setSelected(null);
    if (zone.ref.startsWith("new:")) void drafts.revert(zone.ref).catch(() => toast(tx("saveFailed")));
    else void write(zone.ref, { deleted: true });
  }

  function finish() {
    if (!drawing || drawing.pts.length < 3) return;
    if (drawing.ref) {
      update(drawing.ref, { polygon: drawing.pts });
      setSelected(drawing.ref);
    } else {
      const ref = `new:${uuid()}`;
      const n = zones.length;
      void write(ref, {
        name: `${tx("znNewName")} ${n + 1}`,
        colour: SWATCHES[n % SWATCHES.length]!,
        polygon: drawing.pts,
        postcodePrefixes: [],
        surcharge: "0",
        teamId: null,
        isActive: true,
        sortOrder: Math.max(0, ...zones.map((zone) => zone.sortOrder)) + 1,
      });
      setSelected(ref);
    }
    setDrawing(null);
  }

  const showOnMap = (ref: string) => {
    setSelected(ref);
    setFocus((current) => ({ ref, n: (current?.n ?? 0) + 1 }));
  };

  const taken = (kind: ZoneKind, code: string) => zones.some((zone) => kindOf(zone) === kind && zone.regionCode === code);

  /** The towns' boundaries together, as one boundary for the zone. */
  async function townBoundary(places: ZonePlace[]): Promise<Boundary | null> {
    const parts: Boundary = [];
    for (const place of places) {
      try {
        const { boundary } = await sdk.http.get<{ name: string; boundary: Boundary }>("/api/zones/city-boundary", { ref: place.ref });
        parts.push(...boundary);
      } catch {
        toast(tx("znTownFailed", { name: place.name }));
        return null;
      }
    }
    return parts;
  }

  async function addTowns() {
    if (!towns.places.length) return;
    setLoadingRegion(true);
    try {
      const boundary = await townBoundary(towns.places);
      if (!boundary) return;
      const ref = `new:${uuid()}`;
      const n = zones.length;
      await write(ref, {
        name: towns.places.map((place) => place.name).join(", ").slice(0, 80),
        colour: SWATCHES[n % SWATCHES.length]!,
        kind: "cities",
        regionCode: towns.country === "DE" && towns.state ? towns.state : towns.country,
        boundary,
        places: towns.places,
        polygon: [],
        postcodePrefixes: [],
        surcharge: "0",
        teamId: null,
        isActive: true,
        sortOrder: Math.max(0, ...zones.map((zone) => zone.sortOrder)) + 1,
      });
      setTowns((current) => ({ ...current, places: [] }));
      setMenu(false);
      showOnMap(ref);
    } finally {
      setLoadingRegion(false);
    }
  }

  /** A towns zone gains or loses a town: its boundary follows. */
  async function changeTowns(zone: Zone, places: ZonePlace[]) {
    if (!places.length) return void toast(tx("znLastTown"));
    setLoadingRegion(true);
    try {
      const boundary = await townBoundary(places);
      if (boundary) update(zone.ref, { places, boundary });
    } finally {
      setLoadingRegion(false);
    }
  }

  async function addRegion(kind: "state" | "country", code: string) {
    setMenu(false);
    setLoadingRegion(true);
    try {
      const { boundary } = await sdk.http.get<{ name: string; boundary: Boundary }>("/api/zones/boundary", { kind, code });
      const ref = `new:${uuid()}`;
      const n = zones.length;
      await write(ref, {
        name: regionName(kind, code, "de"),
        colour: SWATCHES[n % SWATCHES.length]!,
        kind,
        regionCode: code,
        boundary,
        polygon: [],
        postcodePrefixes: [],
        surcharge: "0",
        teamId: null,
        isActive: true,
        sortOrder: Math.max(0, ...zones.map((zone) => zone.sortOrder)) + 1,
      });
      showOnMap(ref);
    } catch {
      toast(tx("znBoundaryFailed"));
    } finally {
      setLoadingRegion(false);
    }
  }

  // The checker: a postcode by prefix first (then its city's point), a name
  // by the reference cities — the prototype's rules, over the drafted zones.
  const result = useMemo(() => {
    const q = query.trim();
    if (!q) return null;
    let city: string | null = null;
    let zone: Zone | undefined;
    if (/^\d{2,5}$/.test(q)) {
      zone = zoneByPostcode(zones, q);
      city = POSTCODE_CITY[q.slice(0, 2)] ?? null;
      if (!zone && city) zone = zoneAt(zones, CITIES[city]!);
    } else {
      const lower = q.toLowerCase();
      city = Object.keys(CITIES).find((key) => key.startsWith(lower)) ?? Object.keys(CITIES).find((key) => key.includes(lower)) ?? null;
      if (city) zone = zoneAt(zones, CITIES[city]!);
    }
    const place = city ? cityName(city) : q;
    if (!city && !zone) return null;
    if (zone) {
      const fee = feeNumber(zone.surcharge);
      return { ok: true, text: `${tx("znIn", { place, zone: zone.name })} · ${fee ? `+ ${feeText(fee, locale)}` : tx("znFree")}` };
    }
    return { ok: false, text: `${place}: ${tx("znOutside")}` };
  }, [query, zones, tx, locale]);

  const remoteTerm = !result && term.length >= 3 && term === query.trim() ? term : "";
  const located = useQuery({
    queryKey: ["admin", "zones", "locate", remoteTerm],
    queryFn: () => sdk.http.get<{ results: LocatedPlace[] }>("/api/zones/locate", { q: /^\d{5}$/.test(remoteTerm) ? `${remoteTerm} Deutschland` : remoteTerm }),
    enabled: !!remoteTerm,
    staleTime: 5 * 60_000,
    retry: false,
  });

  const check = useMemo(() => {
    if (!query.trim()) return null;
    if (result) return result;
    if (!remoteTerm || located.isFetching) return { ok: false, text: tx("znChecking") };
    if (located.isError) return { ok: false, text: tx("znLookupFailed") };
    const place = located.data?.results[0];
    if (!place) return { ok: false, text: tx("znNotFound") };
    const zone = zoneForPlace(zones, place);
    if (!zone) return { ok: false, text: `${place.text}: ${tx("znOutside")}` };
    const fee = feeNumber(zone.surcharge);
    return { ok: true, text: `${tx("znIn", { place: place.text, zone: zone.name })} · ${fee ? `+ ${feeText(fee, locale)}` : tx("znFree")}` };
  }, [query, result, remoteTerm, located.isFetching, located.isError, located.data, zones, tx, locale]);

  const coverage = useMemo(
    () =>
      Object.keys(CITIES)
        .map((key) => ({ key, name: cityName(key), zone: zoneAt(zones, CITIES[key]!) }))
        .sort((a, b) => a.name.localeCompare(b.name, "de")),
    [zones],
  );

  return (
    <AdminShell view="zones">
      <section data-screen-label="Service zones" style={{ display: "flex", flexDirection: "column", gap: 18 }}>
        <div style={{ display: "flex", alignItems: "flex-end", justifyContent: "space-between", gap: 16, flexWrap: "wrap" }}>
          <div>
            <h1 style={{ fontSize: 30, fontWeight: 600, letterSpacing: "var(--a-ls-h1)", lineHeight: 1.2 }}>{tx("znTitle")}</h1>
            <p style={{ color: "#686c65", fontSize: 13, marginTop: 6, maxWidth: 620 }}>{tx("znSub")}</p>
          </div>
          {!drawing ? (
            <div ref={menuBox} style={{ position: "relative" }}>
              <button
                type="button"
                className={styles.redBtn}
                aria-expanded={menu}
                disabled={loadingRegion}
                onClick={() => setMenu((open) => !open)}
                style={{ display: "inline-flex", alignItems: "center", gap: 8, minHeight: 40, padding: "0 16px", border: 0, borderRadius: 10, background: "#d71635", color: "#ffffff", fontSize: 13, fontWeight: 650, boxShadow: "0 8px 20px #d7163533" }}
              >
                {loadingRegion ? <span className="a-spin" /> : <Svg d={PLUS} size={14} width={2.6} />}
                {loadingRegion ? tx("znAdding") : tx("znNew")}
              </button>
              {menu ? (
                <div role="menu" style={{ position: "absolute", top: "calc(100% + 8px)", insetInlineEnd: 0, zIndex: 1000, width: 300, display: "flex", flexDirection: "column", gap: 12, padding: 14, background: "#ffffff", border: "1px solid #e3e5de", borderRadius: 12, boxShadow: "0 18px 44px #1d22202e" }}>
                  <button
                    type="button"
                    className={styles.plainBtn}
                    onClick={() => {
                      setMenu(false);
                      setDrawing({ ref: null, pts: [] });
                      setSelected(null);
                    }}
                    style={{ ...cardBtn, minHeight: 38, display: "flex", alignItems: "center", gap: 8, justifyContent: "center" }}
                  >
                    <Svg d="M3 17l6-6 4 4 8-8M14 7h7v7" size={14} width={2} />
                    {tx("znAddDraw")}
                  </button>
                  <label style={{ display: "flex", flexDirection: "column", gap: 5 }}>
                    <span style={{ fontSize: 11.5, fontWeight: 650, color: "#4a514d" }}>{tx("znAddState")}</span>
                    <select value="" onChange={(event) => event.target.value && void addRegion("state", event.target.value)} style={{ ...field, height: 38 }}>
                      <option value="">{tx("znPickState")}</option>
                      {GERMAN_STATES.map((state) => (
                        <option key={state.code} value={state.code} disabled={taken("state", state.code)}>
                          {state[locale]}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label style={{ display: "flex", flexDirection: "column", gap: 5 }}>
                    <span style={{ fontSize: 11.5, fontWeight: 650, color: "#4a514d" }}>{tx("znAddCountry")}</span>
                    <select value="" onChange={(event) => event.target.value && void addRegion("country", event.target.value)} style={{ ...field, height: 38 }}>
                      <option value="">{tx("znPickCountry")}</option>
                      {[...SERVICE_COUNTRY_CODES]
                        .map((code) => ({ code, name: regionName("country", code, locale) }))
                        .sort((a, b) => a.name.localeCompare(b.name, locale))
                        .map((country) => (
                          <option key={country.code} value={country.code} disabled={taken("country", country.code)}>
                            {country.name}
                          </option>
                        ))}
                    </select>
                  </label>
                  <div style={{ display: "flex", flexDirection: "column", gap: 8, paddingTop: 10, borderTop: "1px solid #eef0ea" }}>
                    <span style={{ fontSize: 11.5, fontWeight: 650, color: "#4a514d" }}>{tx("znAddTowns")}</span>
                    <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 6 }}>
                      <label style={{ display: "flex", flexDirection: "column", gap: 3, minWidth: 0 }}>
                        <small style={{ fontSize: 10.5, color: "#686c65" }}>{tx("znCountry")}</small>
                        <select value={towns.country} onChange={(event) => setTowns({ country: event.target.value, state: "", places: [] })} style={{ ...field, height: 34 }}>
                          {[...SERVICE_COUNTRY_CODES]
                            .map((code) => ({ code, name: regionName("country", code, locale) }))
                            .sort((a, b) => a.name.localeCompare(b.name, locale))
                            .map((country) => (
                              <option key={country.code} value={country.code}>
                                {country.name}
                              </option>
                            ))}
                        </select>
                      </label>
                      <label style={{ display: "flex", flexDirection: "column", gap: 3, minWidth: 0 }}>
                        <small style={{ fontSize: 10.5, color: "#686c65" }}>{tx("znState")}</small>
                        <select value={towns.state} disabled={towns.country !== "DE"} onChange={(event) => setTowns((current) => ({ ...current, state: event.target.value }))} style={{ ...field, height: 34 }}>
                          <option value="">{tx("znAnyState")}</option>
                          {GERMAN_STATES.map((state) => (
                            <option key={state.code} value={state.code}>
                              {state[locale]}
                            </option>
                          ))}
                        </select>
                      </label>
                    </div>
                    <TownPicker
                      country={towns.country}
                      state={towns.state}
                      chosen={towns.places}
                      colour={SWATCHES[zones.length % SWATCHES.length]!}
                      disabled={loadingRegion}
                      onAdd={(place) => setTowns((current) => ({ ...current, places: [...current.places, place] }))}
                      onRemove={(ref) => setTowns((current) => ({ ...current, places: current.places.filter((place) => place.ref !== ref) }))}
                    />
                    <small style={{ fontSize: 11, color: "#686c65", lineHeight: 1.45 }}>{tx("znTownsHint")}</small>
                    <button
                      type="button"
                      disabled={!towns.places.length || loadingRegion}
                      onClick={() => void addTowns()}
                      className="a-btn is-sm"
                      style={{ alignSelf: "stretch", justifyContent: "center" }}
                    >
                      {loadingRegion ? tx("znTownsLoading") : towns.places.length === 1 ? tx("znCreateTown") : tx("znCreateTowns", { n: towns.places.length })}
                    </button>
                  </div>
                  <small style={{ fontSize: 11, color: "#686c65", lineHeight: 1.45 }}>{tx("znRegionHint")}</small>
                </div>
              ) : null}
            </div>
          ) : null}
        </div>

        {live.isError ? (
          <div className="a-note is-error" role="alert">
            <span style={{ flex: 1 }}>{tx("loadFailed")}</span>
            <button type="button" className="a-btn is-sm is-ghost" onClick={() => void live.refetch()}>
              {tx("retry")}
            </button>
          </div>
        ) : null}

        <div className={styles.grid}>
          <div className={`${styles.map} ${drawing ? styles.drawing : ""}`}>
            <ZoneMap
              zones={zones}
              selected={selected}
              drawing={drawing}
              focus={focus}
              rtl={rtl}
              tx={tx}
              onMapClick={(point) => {
                if (drawing) setDrawing({ ...drawing, pts: [...drawing.pts, point] });
                else setSelected(zoneHit(zones, point, false)?.ref ?? null);
              }}
              onCornerMoved={(ref, polygon) => update(ref, { polygon })}
              onDrawPointMoved={(pts) => setDrawing((current) => (current ? { ...current, pts } : current))}
            />
            {drawing ? (
              <div
                style={{ position: "absolute", top: 12, left: "50%", transform: "translateX(-50%)", zIndex: 800, width: "max-content", maxWidth: "calc(100% - 100px)", display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap", justifyContent: "center", paddingBlock: 8, paddingInlineStart: 14, paddingInlineEnd: 8, borderRadius: 12, background: "#ffffff", boxShadow: "0 8px 24px #00000026" }}
              >
                <span style={{ fontSize: 12.5, fontWeight: 600, color: "#252b28" }}>{tx("znDrawHint")}</span>
                <span style={{ padding: "3px 9px", borderRadius: 999, background: "#fff1f3", color: "#d71635", fontSize: 11, fontWeight: 650 }}>{tx("znPoints", { n: drawing.pts.length })}</span>
                <div style={{ display: "flex", gap: 6 }}>
                  <button type="button" disabled={!drawing.pts.length} onClick={() => setDrawing({ ...drawing, pts: drawing.pts.slice(0, -1) })} style={toolBtn}>
                    {tx("znUndo")}
                  </button>
                  <button type="button" onClick={() => setDrawing(null)} style={toolBtn}>
                    {tx("znCancel")}
                  </button>
                  <button type="button" disabled={drawing.pts.length < 3} onClick={finish} style={{ minHeight: 32, padding: "0 13px", border: 0, borderRadius: 8, background: "#d71635", color: "#ffffff", fontSize: 12, fontWeight: 650 }}>
                    {tx("znFinish")}
                  </button>
                </div>
              </div>
            ) : null}
          </div>

          <aside style={{ display: "flex", flexDirection: "column", gap: 12, minWidth: 0 }}>
            <span style={eyebrow}>{tx("znZones")}</span>
            {live.isLoading ? (
              <div style={{ ...panel, gap: 10 }}>
                <div className="a-skel" style={{ width: "60%" }} />
                <div className="a-skel" />
              </div>
            ) : zones.length === 0 ? (
              <p style={{ ...panel, padding: 18, fontSize: 12.5, color: "#686c65", textAlign: "center" }}>{tx("znEmpty")}</p>
            ) : null}
            {zones.map((zone) => (
              <ZoneCard
                key={zone.ref}
                zone={zone}
                tx={tx}
                selected={selected === zone.ref}
                edited={drafts.edited(zone.ref)}
                onUpdate={(patch) => update(zone.ref, patch)}
                onShow={() => showOnMap(zone.ref)}
                onRedraw={() => {
                  setSelected(zone.ref);
                  setDrawing({ ref: zone.ref, pts: [] });
                }}
                onDelete={() => remove(zone)}
                toast={toast}
                teams={fleet.data?.teams ?? []}
                locale={locale}
                busy={loadingRegion}
                onTowns={(places) => void changeTowns(zone, places)}
                onEditTeams={() => setTeamsOpen(true)}
              />
            ))}

            <div style={{ ...panel, gap: 10 }}>
              <span style={eyebrow}>{tx("znTest")}</span>
              <input
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder={tx("znTestPh")}
                aria-label={tx("znTest")}
                style={{ width: "100%", height: 38, padding: "0 12px", border: "1px solid #e3e5de", borderRadius: 9, background: "#ffffff", fontSize: 13 }}
              />
              {check ? (
                <p role="status" style={{ padding: "9px 12px", borderRadius: 9, background: check.ok ? "#edf5ed" : "#f5f5f0", color: check.ok ? "#3f705a" : "#4a514d", fontSize: 12.5, fontWeight: 600 }}>
                  <bdi>{check.text}</bdi>
                </p>
              ) : null}
            </div>

            <div style={{ ...panel, gap: 8 }}>
              <span style={eyebrow}>{tx("znCoverage")}</span>
              <div tabIndex={0} style={{ display: "flex", flexDirection: "column", maxHeight: 300, overflowY: "auto" }}>
                {coverage.map((city) => (
                  <div key={city.key} style={{ display: "flex", alignItems: "center", gap: 9, minHeight: 30, borderBottom: "1px solid #f1f1ea", fontSize: 12.5 }}>
                    <i style={{ display: "block", width: 8, height: 8, borderRadius: "50%", background: city.zone ? city.zone.colour : "#cfd3d7", flex: "none" }} />
                    <bdi style={{ flex: 1, minWidth: 0 }}>{city.name}</bdi>
                    <span style={{ color: city.zone ? "#252b28" : "#686c65", fontSize: 12 }}>
                      <bdi>{city.zone ? city.zone.name : tx("znOutside")}</bdi>
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </aside>
        </div>
      </section>
      {teamsOpen ? (
        <EditorDialog title={tx("znTeamsTitle")} hint={tx("znTeamsHint")} doneLabel={tx("znDone")} onClose={() => setTeamsOpen(false)}>
          <TeamsEditor bare />
        </EditorDialog>
      ) : null}
    </AdminShell>
  );
}

// ── Zone card ─────────────────────────────────────────────────────────────

function ZoneCard({
  zone,
  tx,
  selected,
  edited,
  onUpdate,
  onShow,
  onRedraw,
  onDelete,
  toast,
  teams,
  locale,
  busy,
  onTowns,
  onEditTeams,
}: {
  zone: Zone;
  tx: Tx;
  selected: boolean;
  edited: boolean;
  onUpdate: (patch: Partial<ZoneValue>) => void;
  onShow: () => void;
  onRedraw: () => void;
  onDelete: () => void;
  toast: (message: string) => void;
  teams: { id: string; name: string; area?: string | null }[];
  locale: "de" | "en" | "ar" | "tr";
  busy: boolean;
  /** A towns zone's new list of towns. */
  onTowns: (places: ZonePlace[]) => void;
  onEditTeams: () => void;
}) {
  const on = zone.isActive;
  const [feeError, setFeeError] = useState(false);
  const kind = kindOf(zone);
  const drawn = kind === "custom";
  const cities = Object.values(CITIES).filter((point) => hits(zone, point)).length;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 10, padding: 14, border: `1px solid ${selected ? zone.colour : "#e3e5de"}`, borderRadius: 12, background: "#ffffff", boxShadow: selected ? "0 10px 26px #202a2314" : "none" }}>
      <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
        <button type="button" onClick={onShow} aria-label={tx("znShow")} title={tx("znShow")} style={{ width: 22, height: 22, border: 0, borderRadius: 6, background: zone.colour, flex: "none", padding: 0, boxShadow: "inset 0 0 0 1px #00000014" }} />
        <CommitText
          className={styles.name}
          value={zone.name}
          aria-label={tx("znName")}
          onCommit={(text) => {
            if (!text.trim()) {
              toast(tx("needName"));
              return false;
            }
            onUpdate({ name: text.trim() });
            return true;
          }}
          style={{ flex: 1, minWidth: 0, padding: "5px 7px", border: "1px solid transparent", borderRadius: 7, background: "transparent", fontSize: 14, fontWeight: 650, color: "#1d2220" }}
        />
        {edited ? <i title={tx("edited")} style={{ display: "block", width: 7, height: 7, borderRadius: "50%", background: "#ffcb08", flex: "none" }} /> : null}
        {!on ? <span style={{ fontSize: 10.5, fontWeight: 650, color: "#686c65" }}>{tx("znOff")}</span> : null}
        <button
          type="button"
          role="switch"
          aria-checked={on}
          aria-label={tx("znOnOff")}
          onClick={() => onUpdate({ isActive: !on })}
          style={{ position: "relative", width: 38, height: 22, flex: "none", border: 0, borderRadius: 999, background: on ? "#d71635" : "#cfd3d7", padding: 0, transition: "background .15s" }}
        >
          <i style={{ position: "absolute", top: 2, insetInlineStart: on ? 18 : 2, display: "block", width: 18, height: 18, borderRadius: "50%", background: "#ffffff", boxShadow: "0 1px 3px #00000033", transition: "inset-inline-start .15s" }} />
        </button>
      </div>
      {!drawn ? (
        <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
          <span style={{ padding: "3px 9px", borderRadius: 999, background: "#eef3fb", color: "#2d5a8c", fontSize: 11, fontWeight: 650 }}>
            {tx(kind === "state" ? "znKindState" : kind === "cities" ? "znKindTowns" : "znKindCountry", { name: regionName(kind, zone.regionCode, locale) })}
          </span>
          <span style={{ fontSize: 11, color: "#686c65" }}>{tx("znOfficial")}</span>
        </div>
      ) : null}
      {kind === "cities" ? (
        <div style={{ display: "flex", flexDirection: "column", gap: 4, minWidth: 0 }}>
          <span style={{ fontSize: 10.5, fontWeight: 600, color: "#686c65" }}>{tx("znTowns")}</span>
          <TownPicker
            country={(zone.regionCode ?? "DE").slice(0, 2)}
            state={zone.regionCode?.includes("-") ? zone.regionCode : ""}
            chosen={zone.places ?? []}
            colour={zone.colour}
            disabled={busy}
            onAdd={(place) => onTowns([...(zone.places ?? []), place])}
            onRemove={(ref) => onTowns((zone.places ?? []).filter((place) => place.ref !== ref))}
          />
        </div>
      ) : null}
      <div style={{ display: "grid", gridTemplateColumns: drawn ? "repeat(2, minmax(0, 1fr))" : "minmax(0, 1fr)", gap: 8 }}>
        <label style={{ display: "flex", flexDirection: "column", gap: 4, minWidth: 0 }}>
          <span style={{ fontSize: 10.5, fontWeight: 600, color: "#686c65" }}>{tx("znFee")}</span>
          <CommitText
            value={feeNumber(zone.surcharge) ? String(feeNumber(zone.surcharge)) : zone.surcharge === "0" || zone.surcharge === "0.00" ? "0" : zone.surcharge}
            inputMode="decimal"
            placeholder="0"
            aria-invalid={feeError || undefined}
            onCommit={(text) => {
              const clean = (text.trim() || "0").replace(/^€\s*|\s*€$/g, "").replace(",", ".");
              if (!/^\d{1,6}(\.\d{1,2})?$/.test(clean)) {
                setFeeError(true);
                toast(tx("badFee"));
                return false;
              }
              setFeeError(false);
              onUpdate({ surcharge: clean });
              return true;
            }}
            style={{ ...field, ...(feeError ? { border: "1px solid #d71635", background: "#fff6f6" } : null) }}
          />
        </label>
        {drawn ? (
        <label style={{ display: "flex", flexDirection: "column", gap: 4, minWidth: 0 }}>
          <span style={{ fontSize: 10.5, fontWeight: 600, color: "#686c65" }}>{tx("znPlz")}</span>
          <CommitText
            dir="ltr"
            value={zone.postcodePrefixes.join(", ")}
            placeholder="50, 51"
            onCommit={(text) => {
              const prefixes = [...new Set(text.split(/[\s,;،]+/).filter(Boolean))];
              if ((text.trim() && !prefixes.length) || prefixes.length > 60 || prefixes.some((part) => !/^\d{1,5}$/.test(part))) {
                toast(tx("badPrefixes"));
                return false;
              }
              onUpdate({ postcodePrefixes: prefixes });
              return true;
            }}
            style={{ ...field, font: "12.5px ui-monospace, Menlo, monospace" }}
          />
        </label>
        ) : null}
      </div>
      <label style={{ display: "flex", flexDirection: "column", gap: 4, minWidth: 0 }}>
        <span style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 8 }}>
          <span style={{ fontSize: 10.5, fontWeight: 600, color: "#686c65" }}>{tx("znTeam")}</span>
          <button
            type="button"
            onClick={(event) => {
              event.preventDefault();
              onEditTeams();
            }}
            style={{ padding: 0, border: 0, background: "transparent", color: "#b7122b", fontSize: 11, fontWeight: 600, cursor: "pointer" }}
          >
            {tx("znTeamsEdit")}
          </button>
        </span>
        <select
          value={zone.teamId ?? ""}
          onChange={(event) => onUpdate({ teamId: event.target.value || null })}
          style={{ ...field, paddingInlineEnd: 28 }}
        >
          <option value="">{tx("znNoTeam")}</option>
          {teams.map((team) => (
            <option key={team.id} value={team.id}>
              {teamLabel(team)}
            </option>
          ))}
          {/* A team switched off since: still shown, so the zone does not silently look unassigned. */}
          {zone.teamId && !teams.some((team) => team.id === zone.teamId) ? <option value={zone.teamId}>{tx("znTeamGone")}</option> : null}
        </select>
        <small style={{ fontSize: 11, color: "#686c65", lineHeight: 1.4 }}>{tx("znTeamHint")}</small>
      </label>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}>
        <div style={{ display: "flex", gap: 5 }}>
          {SWATCHES.map((colour) => (
            <button
              key={colour}
              type="button"
              aria-label={colour}
              aria-pressed={colour === zone.colour.toLowerCase()}
              onClick={() => onUpdate({ colour })}
              style={{ width: 20, height: 20, borderRadius: "50%", background: colour, border: `2px solid ${colour === zone.colour.toLowerCase() ? "#1d2220" : "#ffffff"}`, padding: 0, boxShadow: "0 0 0 1px #e3e5de" }}
            />
          ))}
        </div>
        {drawn ? <span style={{ fontSize: 11.5, color: "#686c65" }}>{tx("znMeta", { n: cities, a: areaKm2(zone.polygon).toLocaleString("en-US") })}</span> : null}
      </div>
      <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
        <button type="button" className={styles.plainBtn} onClick={onShow} style={cardBtn}>
          {tx("znShow")}
        </button>
        {drawn ? (
          <button type="button" className={styles.plainBtn} onClick={onRedraw} style={cardBtn}>
            {tx("znRedraw")}
          </button>
        ) : null}
        <button type="button" className={styles.deleteBtn} onClick={onDelete} style={{ ...cardBtn, border: "1px solid #f3c9d0", background: "#fff6f6", color: "#b7122b" }}>
          {tx("znDelete")}
        </button>
      </div>
    </div>
  );
}

// ── Map ───────────────────────────────────────────────────────────────────

function ZoneMap({
  zones,
  selected,
  drawing,
  focus,
  rtl,
  tx,
  onMapClick,
  onCornerMoved,
  onDrawPointMoved,
}: {
  zones: Zone[];
  selected: string | null;
  drawing: { ref: string | null; pts: Point[] } | null;
  focus: { ref: string; n: number } | null;
  rtl: boolean;
  tx: Tx;
  onMapClick: (point: Point) => void;
  onCornerMoved: (ref: string, polygon: Point[]) => void;
  onDrawPointMoved: (pts: Point[]) => void;
}) {
  const el = useRef<HTMLDivElement>(null);
  const map = useRef<Leaflet>(null);
  const layer = useRef<Leaflet>(null);
  const [lib, setLib] = useState<Leaflet>(null);
  const [failed, setFailed] = useState(false);
  // The map's own listeners outlive renders; they read the latest handlers here.
  const handlers = useRef({ onMapClick, onCornerMoved, onDrawPointMoved });
  handlers.current = { onMapClick, onCornerMoved, onDrawPointMoved };

  useEffect(() => {
    let alive = true;
    loadLeaflet()
      .then((L) => alive && setLib(() => L))
      .catch(() => alive && setFailed(true));
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    if (!lib || !el.current) return;
    const L = lib;
    const m = L.map(el.current, { zoomControl: false, attributionControl: true, scrollWheelZoom: true }).setView([51.3, 7.05], 9);
    L.control.zoom({ position: rtl ? "topleft" : "topright" }).addTo(m);
    L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
      attribution: "© OpenStreetMap",
      subdomains: "abc",
      maxZoom: 19,
    }).addTo(m);
    layer.current = L.layerGroup().addTo(m);
    m.on("click", (event: { latlng: { lat: number; lng: number } }) =>
      handlers.current.onMapClick([Number(event.latlng.lat.toFixed(5)), Number(event.latlng.lng.toFixed(5))]),
    );
    map.current = m;
    const resize = new ResizeObserver(() => m.invalidateSize());
    resize.observe(el.current);
    return () => {
      resize.disconnect();
      m.remove();
      map.current = null;
      layer.current = null;
    };
    // The zoom control's side follows the language the map was opened in.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lib]);

  useEffect(() => {
    const L = lib;
    const group = layer.current;
    if (!L || !group) return;
    group.clearLayers();

    const cornerIcon = (colour: string, first = false) =>
      L.divIcon({
        className: "",
        html: `<span class="${styles.corner}" style="color:${ink(colour)};${first ? "width:14px;height:14px" : ""}"></span>`,
        iconSize: first ? [14, 14] : [12, 12],
        iconAnchor: first ? [7, 7] : [6, 6],
      });

    for (const zone of [...zones].sort((a, b) => KIND_RANK[kindOf(b)] - KIND_RANK[kindOf(a)])) {
      const drawn = kindOf(zone) === "custom";
      if (!drawn) {
        if (!zone.boundary?.length) continue;
        const on = selected === zone.ref;
        L.polygon(zone.boundary, {
          color: zone.colour,
          weight: on ? 3 : drawing ? 1 : 1.6,
          opacity: zone.isActive ? 0.9 : 0.45,
          dashArray: zone.isActive ? null : "6 6",
          fillColor: zone.colour,
          fillOpacity: drawing ? 0.03 : on ? 0.18 : 0.07,
        })
          .addTo(group)
          .bindTooltip(zone.name, { sticky: true });
        continue;
      }
      if (zone.polygon.length < 3 || (drawing && drawing.ref === zone.ref)) continue;
      const on = selected === zone.ref;
      const faint = Boolean(drawing);
      const polygon = L.polygon(zone.polygon, {
        color: zone.colour,
        weight: on ? 3 : faint ? 1 : 1.6,
        opacity: zone.isActive ? 0.9 : 0.45,
        dashArray: zone.isActive ? null : "6 6",
        fillColor: zone.colour,
        fillOpacity: faint ? 0.05 : on ? 0.26 : 0.13,
      }).addTo(group);
      polygon.bindTooltip(zone.name, { sticky: true });

      // The selected zone's corners can be dragged to reshape it.
      if (on && !drawing) {
        const pts = zone.polygon.map((p) => [...p] as Point);
        pts.forEach((point, index) => {
          const marker = L.marker(point, { draggable: true, icon: cornerIcon(zone.colour), title: tx("moveCorner"), keyboard: false, zIndexOffset: 500 }).addTo(group);
          marker.on("drag", () => {
            const at = marker.getLatLng();
            pts[index] = [at.lat, at.lng];
            polygon.setLatLngs(pts);
          });
          marker.on("dragend", () => {
            const at = marker.getLatLng();
            pts[index] = [Number(at.lat.toFixed(5)), Number(at.lng.toFixed(5))];
            handlers.current.onCornerMoved(zone.ref, pts.slice());
          });
        });
      }
    }

    for (const [key, point] of Object.entries(CITIES)) {
      const zone = zoneAt(zones, point);
      L.circleMarker(point, { radius: 4, color: "#ffffff", weight: 1.5, fillColor: zone ? ink(zone.colour) : "#686c65", fillOpacity: 1, interactive: true, bubblingMouseEvents: true })
        .bindTooltip(cityName(key))
        .addTo(group);
    }

    if (drawing && drawing.pts.length) {
      const pts = drawing.pts.map((p) => [...p] as Point);
      const line = L.polyline(pts.length > 2 ? [...pts, pts[0]] : pts, { color: "#d71635", weight: 2.5, dashArray: "6 6", interactive: false }).addTo(group);
      const fill = pts.length > 2 ? L.polygon(pts, { stroke: false, fillColor: "#d71635", fillOpacity: 0.12, interactive: false }).addTo(group) : null;
      pts.forEach((point, index) => {
        const marker = L.marker(point, { draggable: true, icon: cornerIcon("#d71635", index === 0), title: tx("moveCorner"), keyboard: false, zIndexOffset: 600 }).addTo(group);
        marker.on("drag", () => {
          const at = marker.getLatLng();
          pts[index] = [at.lat, at.lng];
          line.setLatLngs(pts.length > 2 ? [...pts, pts[0]] : pts);
          fill?.setLatLngs(pts);
        });
        marker.on("dragend", () => {
          const at = marker.getLatLng();
          pts[index] = [Number(at.lat.toFixed(5)), Number(at.lng.toFixed(5))];
          handlers.current.onDrawPointMoved(pts.slice());
        });
      });
    }
  }, [lib, zones, selected, drawing, tx]);

  useEffect(() => {
    const L = lib;
    if (!L || !map.current || !focus) return;
    const zone = zones.find((entry) => entry.ref === focus.ref);
    const shape = zone ? (kindOf(zone) === "custom" ? zone.polygon : (zone.boundary ?? []).flat(2)) : [];
    if (shape.length > 2) map.current.flyToBounds(L.latLngBounds(shape), { padding: [50, 50], duration: 0.7 });
    // Only a new request moves the map, not an edit of the zone it shows.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lib, focus]);

  return (
    <>
      <div ref={el} style={{ position: "absolute", inset: 0 }} />
      {failed ? (
        <p role="alert" className="a-note is-error" style={{ position: "absolute", top: 12, insetInlineStart: 12, zIndex: 900 }}>
          {tx("mapFailed")}
        </p>
      ) : null}
    </>
  );
}

// ── Pieces ────────────────────────────────────────────────────────────────

/**
 * Saves when you leave the field (or press Enter). `onCommit` returns false
 * to refuse the value, which puts the field back to what is saved.
 */
function CommitText({
  value,
  onCommit,
  ...rest
}: {
  value: string;
  onCommit: (value: string) => boolean | void;
  dir?: "ltr" | "rtl";
  placeholder?: string;
  inputMode?: "decimal" | "text";
  className?: string | undefined;
  style?: CSSProperties;
  "aria-label"?: string;
  "aria-invalid"?: boolean | undefined;
}) {
  const [text, setText] = useState(value);
  const focused = useRef(false);

  useEffect(() => {
    if (!focused.current) setText(value);
  }, [value]);

  return (
    <input
      {...rest}
      value={text}
      onFocus={() => {
        focused.current = true;
      }}
      onChange={(event) => setText(event.target.value)}
      onBlur={() => {
        focused.current = false;
        if (text !== value && onCommit(text) === false) setText(value);
      }}
      onKeyDown={(event) => {
        if (event.key === "Enter") (event.target as HTMLInputElement).blur();
      }}
    />
  );
}

function Svg({ d, size = 18, width = 1.8 }: { d: string; size?: number; width?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={width} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={d} />
    </svg>
  );
}

const panel: CSSProperties = { display: "flex", flexDirection: "column", padding: 14, background: "#ffffff", border: "1px solid #e3e5de", borderRadius: 12, boxShadow: "0 12px 36px #202a2308" };
const eyebrow: CSSProperties = { fontSize: 9.5, fontWeight: 650, letterSpacing: "var(--a-ls-eye)", color: "#686c65" };
const field: CSSProperties = { width: "100%", minWidth: 0, height: 34, padding: "0 10px", border: "1px solid #e3e5de", borderRadius: 8, background: "#ffffff", fontSize: 13 };
const toolBtn: CSSProperties = { minHeight: 32, padding: "0 11px", border: "1px solid #e3e5de", borderRadius: 8, background: "#ffffff", fontSize: 12, fontWeight: 600 };
const cardBtn: CSSProperties = { minHeight: 30, padding: "0 11px", border: "1px solid #e3e5de", borderRadius: 8, background: "#ffffff", fontSize: 12, fontWeight: 600 };
