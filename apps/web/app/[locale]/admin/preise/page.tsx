"use client";

import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useEffect, useMemo, useState, type CSSProperties } from "react";

import { AdminShell } from "@/app/components/admin/AdminShell";
import { useDrafts } from "@/lib/admin/drafts";
import { SERVICE_TEXT, formatDate } from "@/lib/admin/format";
import { ADMIN_PATHS } from "@/lib/admin/nav";
import { defineText, useText } from "@/lib/admin/text";
import { textAny, type CatalogService } from "@/lib/booking/catalog";
import { useApi } from "@/lib/api";
import { useI18n } from "@/lib/i18n/provider";

import { PRICE_GROUPS, PRICE_TEXT, PRICE_UNITS, defaultUnit, type PriceGroup, type PriceItem, type PriceUnit } from "./price-items";

const TEXT = defineText({
  priceTitle: { de: "Preise", en: "Pricing", ar: "الأسعار", tr: "Fiyatlandırma" },
  priceSub: {
    de: "Jede Leistung hat ihre eigenen Preise: die Sätze, mit denen die Buchungsseite rechnet, und die Preisliste des Teams für Angebote und Rechnungen.",
    en: "Every service has its own prices: the rates the booking site calculates with, and the team's price list for quotes and invoices.",
    ar: "لكل خدمة أسعارها: الأسعار التي يحسب بها موقع الحجز، وقائمة أسعار الفريق للعروض والفواتير.",
    tr: "Her hizmetin kendi fiyatları var: rezervasyon sitesinin hesapladığı oranlar ve ekibin teklif ve faturalar için fiyat listesi.",
  },
  vatInSettings: { de: "Den MwSt.-Satz finden Sie in den Einstellungen.", en: "The VAT rate is in Settings.", ar: "تجد نسبة الضريبة في الإعدادات.", tr: "KDV oranı Ayarlar'dadır." },
  invalid: { de: "Geben Sie 0 oder mehr ein.", en: "Enter 0 or more.", ar: "أدخل 0 أو أكثر.", tr: "0 veya daha fazla girin." },
  holidays: { de: "Feiertage", en: "Public holiday dates", ar: "تواريخ العطل الرسمية", tr: "Resmî tatil günleri" },
  addDate: { de: "Datum hinzufügen", en: "Add date", ar: "إضافة تاريخ", tr: "Tarih ekle" },
  remove: { de: "Entfernen", en: "Remove", ar: "حذف", tr: "Kaldır" },
  loadFailed: { de: "Die Preise konnten nicht geladen werden.", en: "The prices could not be loaded.", ar: "تعذّر تحميل الأسعار.", tr: "Fiyatlar yüklenemedi." },
  saveFailed: { de: "Der Entwurf konnte nicht gespeichert werden.", en: "The draft could not be saved.", ar: "تعذّر حفظ المسودة.", tr: "Taslak kaydedilemedi." },
  tabGeneral: { de: "Allgemein", en: "General", ar: "عام", tr: "Genel" },
  servicesLabel: { de: "Leistungen", en: "Services", ar: "الخدمات", tr: "Hizmetler" },
  siteRates: { de: "Preise der Buchungsseite", en: "Booking site rates", ar: "أسعار حاسبة الموقع", tr: "Rezervasyon sitesi oranları" },
  siteRatesSub: {
    de: "Damit rechnet die Buchungsseite den Preis für Kunden aus. Inklusive MwSt.",
    en: "The booking site calculates the customer's price with these. VAT included.",
    ar: "بهذه الأسعار يحسب الموقع سعر الزبون. شاملة الضريبة.",
    tr: "Rezervasyon sitesi müşteri fiyatını bunlarla hesaplar. KDV dahil.",
  },
  teamList: { de: "Preisliste des Teams", en: "Team price list", ar: "قائمة أسعار الفريق", tr: "Ekip fiyat listesi" },
  teamListSub: {
    de: "Netto, ohne MwSt. Das Team wählt daraus beim Schreiben von Angeboten und Rechnungen. Die Buchungsseite rechnet nicht damit.",
    en: "Net, without VAT. The team picks from it when writing quotes and invoices. The booking site does not calculate with it.",
    ar: "أسعار صافية بلا ضريبة. يختار منها الفريق عند كتابة العروض والفواتير، ولا يحسب بها الموقع.",
    tr: "Net, KDV hariç. Ekip teklif ve fatura yazarken buradan seçer. Rezervasyon sitesi bununla hesaplamaz.",
  },
  noSiteRates: {
    de: "Für diese Leistung rechnet die Buchungsseite keinen Preis: das Team erstellt ein Angebot.",
    en: "The booking site doesn't calculate a price for this service: the team writes a quote.",
    ar: "لا يحسب الموقع سعرًا لهذه الخدمة، بل يكتب الفريق عرض سعر.",
    tr: "Rezervasyon sitesi bu hizmet için fiyat hesaplamaz: ekip teklif yazar.",
  },
  disposalNote: {
    de: "Die Preise pro Gegenstand für Entrümpelung stehen im Katalog.",
    en: "The per-item disposal prices are in the catalogue.",
    ar: "أسعار إزالة كل قطعة موجودة في الكتالوج.",
    tr: "Parça başı tasfiye fiyatları katalogdadır.",
  },
  openCatalog: { de: "Katalog öffnen", en: "Open the catalogue", ar: "فتح الكتالوج", tr: "Kataloğu aç" },
  colName: { de: "Bezeichnung", en: "Name", ar: "الاسم", tr: "Ad" },
  colAmount: { de: "Preis (netto)", en: "Price (net)", ar: "السعر (صافٍ)", tr: "Fiyat (net)" },
  colUnit: { de: "Einheit", en: "Unit", ar: "الوحدة", tr: "Birim" },
  colNote: { de: "Hinweis", en: "Note", ar: "ملاحظة", tr: "Not" },
  colActive: { de: "Aktiv", en: "Active", ar: "مفعّل", tr: "Etkin" },
  addPrice: { de: "Preis hinzufügen", en: "Add price", ar: "إضافة سعر", tr: "Fiyat ekle" },
  namePh: { de: "z. B. Umzugshelfer", en: "e.g. Mover", ar: "مثال: عامل نقل", tr: "örn. Taşıyıcı" },
  notePh: { de: "optional", en: "optional", ar: "اختياري", tr: "isteğe bağlı" },
  needName: { de: "Geben Sie einen Namen und einen Preis ein.", en: "Enter a name and a price.", ar: "اكتب الاسم والسعر.", tr: "Bir ad ve fiyat girin." },
  emptyGroup: { de: "Noch keine Preise.", en: "No prices yet.", ar: "لا توجد أسعار بعد.", tr: "Henüz fiyat yok." },
  deleteConfirm: { de: "Diesen Preis löschen?", en: "Delete this price?", ar: "حذف هذا السعر؟", tr: "Bu fiyat silinsin mi?" },
  g_moving: { de: "Umzug", en: "Moving", ar: "النقل", tr: "Taşınma" },
  g_moving_sub: { de: "Strecke, Volumen, Team und Zugang.", en: "Distance, volume, crew and access.", ar: "المسافة والحجم والفريق وسهولة الوصول.", tr: "Mesafe, hacim, ekip ve erişim." },
  g_cleaning: { de: "Reinigung", en: "Cleaning", ar: "التنظيف", tr: "Temizlik" },
  g_cleaning_sub: { de: "Fläche und Mindestauftrag.", en: "Floor area and minimum order.", ar: "المساحة والحد الأدنى للطلب.", tr: "Alan ve minimum sipariş." },
  g_windows: { de: "Fenster", en: "Windows", ar: "النوافذ", tr: "Pencereler" },
  g_disposal: { de: "Pauschalpreise je Stück", en: "All-inclusive price per piece", ar: "سعر شامل لكل قطعة", tr: "Parça başına her şey dahil fiyat" },
  g_disposal_sub: {
    de: "Tragen, Transport und Entsorgungsgebühren inklusive. Damit bucht der Kunde die Entrümpelung sofort; 0 = das Team bepreist auf Anfrage.",
    en: "Carrying, transport and disposal fees included. The customer books the clearance at once; 0 = the team prices it on request.",
    ar: "يشمل الحمل والنقل ورسوم التخلّص. بهذا يحجز الزبون فوراً؛ 0 = يحدّد الفريق السعر حسب الطلب.",
    tr: "Taşıma, nakliye ve imha ücretleri dahil. Müşteri hemen rezervasyon yapar; 0 = ekip talep üzerine fiyatlandırır.",
  },
  g_windows_sub: { de: "Bei 0 bepreist das Team auf Anfrage.", en: "Set 0 and the team prices it on request.", ar: "اكتب 0 ليحدّد الفريق السعر حسب الطلب.", tr: "0 girerseniz ekip talep üzerine fiyatlandırır." },
  g_assembly: { de: "Ab- & Aufbau", en: "Dismantling & assembly", ar: "الفك والتركيب", tr: "Söküm ve montaj" },
  g_assembly_sub: { de: "Pro Möbelstück.", en: "Per piece of furniture.", ar: "لكل قطعة أثاث.", tr: "Mobilya parçası başına." },
  g_surcharge: { de: "Zuschläge", en: "Surcharges", ar: "الرسوم الإضافية", tr: "Ek ücretler" },
  g_surcharge_sub: {
    de: "Kommt hinzu, wenn ein Einsatz auf einen Samstag oder Feiertag fällt.",
    en: "Added when a job falls on a Saturday or a public holiday.",
    ar: "تُضاف عندما يقع موعد التنفيذ يوم سبت أو في عطلة رسمية.",
    tr: "İş cumartesiye veya resmî tatile denk geldiğinde eklenir.",
  },
  g_addons: { de: "Zusatzleistungen", en: "Add-ons", ar: "خدمات إضافية", tr: "Ek hizmetler" },
  g_addons_sub: { de: "Kunden können sie bei der Buchung dazu wählen.", en: "Customers can add them when they book.", ar: "يختارها الزبون عند الحجز.", tr: "Müşteriler rezervasyonda ekleyebilir." },
  g_terms: { de: "Anzahlung", en: "Deposit", ar: "الدفعة الأولى", tr: "Ön ödeme" },
  g_terms_sub: { de: "Anteil des Preises, der bei der Buchung fällig wird.", en: "The share of the price due when booking.", ar: "نسبة السعر المستحقة عند الحجز.", tr: "Rezervasyonda ödenecek fiyat payı." },
  km: { de: "Strecke", en: "Distance", ar: "المسافة", tr: "Mesafe" },
  m3: { de: "Transportvolumen", en: "Transport volume", ar: "حجم النقل", tr: "Taşıma hacmi" },
  hour: { de: "Träger, pro Stunde", en: "Mover, per hour", ar: "عامل النقل، بالساعة", tr: "Taşıyıcı, saat başı" },
  floor_move: { de: "Treppen ohne Aufzug", en: "Stairs without elevator", ar: "الدرج بدون مصعد", tr: "Asansörsüz merdiven" },
  floor_large: { de: "Große Teile über die Treppe", en: "Large items by stairs", ar: "القطع الكبيرة على الدرج", tr: "Büyük eşyalar merdivenden" },
  pack: { de: "Packservice", en: "Packing service", ar: "خدمة التغليف", tr: "Paketleme hizmeti" },
  move_min: { de: "Mindestauftrag Umzug", en: "Minimum moving order", ar: "الحد الأدنى لطلب النقل", tr: "Minimum taşınma siparişi" },
  clean_m2: { de: "Umzugsreinigung", en: "Moving clean", ar: "تنظيف عند الانتقال", tr: "Taşınma temizliği" },
  clean_min: { de: "Mindestauftrag Reinigung", en: "Minimum cleaning order", ar: "الحد الأدنى لطلب التنظيف", tr: "Minimum temizlik siparişi" },
  win_small: { de: "Kleines Fenster (Bad, WC, Keller)", en: "Small window (bathroom, WC, cellar)", ar: "نافذة صغيرة (حمّام، مرحاض، قبو)", tr: "Küçük pencere (banyo, WC, bodrum)" },
  win_single: { de: "Fenster, einflügelig", en: "Window, one casement", ar: "نافذة بجناح واحد", tr: "Tek kanatlı pencere" },
  win_standard: { de: "Fenster, zweiflügelig", en: "Window, two casements", ar: "نافذة بجناحين", tr: "Çift kanatlı pencere" },
  win_triple: { de: "Fenster, dreiflügelig / breit", en: "Window, three casements / wide", ar: "نافذة عريضة بثلاثة أجنحة", tr: "Üç kanatlı / geniş pencere" },
  win_muntin: { de: "Sprossenfenster", en: "Window with glazing bars", ar: "نافذة مقسّمة بقضبان (شبكة)", tr: "Kayıtlı (çıtalı) pencere" },
  win_floor: { de: "Bodentiefes Fenster / französischer Balkon", en: "Floor-length window / French balcony", ar: "نافذة حتى الأرض / شرفة فرنسية", tr: "Yere kadar pencere / Fransız balkonu" },
  win_patio: { de: "Balkon- / Terrassentür", en: "Balcony / terrace door", ar: "باب شرفة / تراس", tr: "Balkon / teras kapısı" },
  win_glass_door: { de: "Haus- oder Zimmertür mit Glas", en: "Front or room door with glass", ar: "باب منزل أو غرفة فيه زجاج", tr: "Camlı dış veya iç kapı" },
  win_large: { de: "Glasfront / Hebe-Schiebetür", en: "Glass front / lift-and-slide door", ar: "واجهة زجاجية / باب منزلق", tr: "Cam cephe / sürme kapı" },
  win_roof: { de: "Dachfenster / Lichtkuppel", en: "Roof window / skylight dome", ar: "نافذة سقف / قبة إضاءة", tr: "Çatı penceresi / ışık kubbesi" },
  win_special: { de: "Sonderform (rund, Bogen, Dreieck)", en: "Special shape (round, arched, triangular)", ar: "شكل خاص (دائري، مقوّس، مثلث)", tr: "Özel şekil (yuvarlak, kemerli, üçgen)" },
  win_shop: { de: "Schaufenster", en: "Shop window", ar: "واجهة محل (فترينة)", tr: "Vitrin camı" },
  win_conservatory: { de: "Wintergarten / Glasdach", en: "Conservatory / glass roof", ar: "حديقة شتوية / سقف زجاجي", tr: "Kış bahçesi / cam çatı" },
  disp_large_furniture: { de: "Große Möbel", en: "Large furniture", ar: "أثاث كبير", tr: "Büyük mobilya" },
  disp_small_furniture: { de: "Kleine Möbel", en: "Small furniture", ar: "أثاث صغير", tr: "Küçük mobilya" },
  disp_large_electronics: { de: "Großgeräte & Elektronik", en: "Large appliances & electronics", ar: "أجهزة كبيرة وإلكترونيات", tr: "Büyük cihazlar ve elektronik" },
  disp_small_electronics: { de: "Kleinelektronik", en: "Small electronics", ar: "إلكترونيات صغيرة", tr: "Küçük elektronik" },
  disp_min: { de: "Mindestauftrag Entrümpelung", en: "Minimum clearance order", ar: "الحد الأدنى لطلب التخلّص", tr: "Minimum boşaltma siparişi" },
  asm_dis: { de: "Abbau", en: "Dismantling", ar: "فك", tr: "Söküm" },
  asm_re: { de: "Aufbau", en: "Assembly", ar: "تركيب", tr: "Montaj" },
  asm_both: { de: "Ab- + Aufbau", en: "Dismantling + assembly", ar: "فك وتركيب", tr: "Söküm + montaj" },
  sat_move: { de: "Samstag · Umzug", en: "Saturday · moving", ar: "يوم السبت · النقل", tr: "Cumartesi · taşınma" },
  sat_other: { de: "Samstag · Reinigung & Renovierung", en: "Saturday · cleaning & renovation", ar: "يوم السبت · التنظيف والترميم", tr: "Cumartesi · temizlik ve tadilat" },
  holiday: { de: "Feiertag", en: "Public holiday", ar: "عطلة رسمية", tr: "Resmî tatil" },
  parking_zone: { de: "Halteverbotszone", en: "No-parking zone", ar: "منطقة منع الوقوف للشاحنة", tr: "Park yasağı alanı" },
  transport_insurance: { de: "Transportversicherung", en: "Transport insurance", ar: "تأمين النقل", tr: "Taşıma sigortası" },
  deposit_percent: { de: "Anzahlung", en: "Deposit", ar: "الدفعة الأولى", tr: "Ön ödeme" },
  u_km: { de: "/ km", en: "/ km", ar: "/ كم", tr: "/ km" },
  u_m3: { de: "/ m³", en: "/ m³", ar: "/ م³", tr: "/ m³" },
  u_hour: { de: "/ Std.", en: "/ hour", ar: "/ ساعة", tr: "/ saat" },
  u_floor: { de: "/ Etage", en: "/ floor", ar: "/ طابق", tr: "/ kat" },
  u_order: { de: "pro Auftrag", en: "per order", ar: "لكل طلب", tr: "sipariş başına" },
  u_m2: { de: "/ m²", en: "/ m²", ar: "/ م²", tr: "/ m²" },
  u_win: { de: "/ Fenster", en: "/ window", ar: "/ نافذة", tr: "/ pencere" },
  u_door: { de: "/ Tür", en: "/ door", ar: "/ باب", tr: "/ kapı" },
  u_unit: { de: "/ Element", en: "/ unit", ar: "/ قطعة", tr: "/ adet" },
  u_piece: { de: "/ Stück", en: "/ piece", ar: "/ قطعة", tr: "/ parça" },
  u_job: { de: "pro Einsatz", en: "per job", ar: "لكل مهمة", tr: "iş başına" },
  u_zone: { de: "pro Zone", en: "per zone", ar: "لكل منطقة", tr: "alan başına" },
  u_percent: { de: "des Preises", en: "of the price", ar: "من السعر", tr: "fiyatın" },
  pg_workers_sub: { de: "Lohn pro Person, Stunde oder Tag.", en: "Pay per person, hour or day.", ar: "أجر العامل بالساعة أو باليوم.", tr: "Kişi, saat veya gün başı ücret." },
  pg_vehicles_sub: { de: "Nach Größe: Transporter, 7,5 t, 12 t …", en: "By size: van, 7.5 t, 12 t …", ar: "حسب الحجم: فان، 7.5 طن، 12 طن…", tr: "Boyuta göre: kamyonet, 7,5 t, 12 t …" },
  pg_assembly_sub: { de: "Küchen, Schränke, Lampen, Geräte …", en: "Kitchens, wardrobes, lamps, appliances …", ar: "المطابخ والخزائن والإنارة والأجهزة…", tr: "Mutfaklar, dolaplar, lambalar, cihazlar …" },
  pg_fees_sub: { de: "Halteverbot, lange Wege, Entsorgung, Wochenende …", en: "No-parking zones, long carries, disposal, weekends …", ar: "منع الوقوف، المسافات الطويلة، التخلص، العطل…", tr: "Park yasağı, uzun taşıma, atık, hafta sonu …" },
  pg_other_sub: { de: "Alles, was sonst zur Leistung gehört.", en: "Anything else that belongs to the service.", ar: "أي سعر آخر يخص الخدمة.", tr: "Hizmete ait diğer her şey." },
});

type Key = keyof typeof TEXT;

interface RateGroup {
  title: Key;
  sub: Key;
  rows: [string, Key][];
  surcharge?: boolean;
  percent?: boolean;
}

const RATE_GROUPS: Record<string, RateGroup[]> = {
  moving: [
    { title: "g_moving", sub: "g_moving_sub", rows: [["km", "u_km"], ["m3", "u_m3"], ["hour", "u_hour"], ["floor_move", "u_floor"], ["floor_large", "u_floor"], ["pack", "u_m3"], ["move_min", "u_order"]] },
    { title: "g_assembly", sub: "g_assembly_sub", rows: [["asm_dis", "u_piece"], ["asm_re", "u_piece"], ["asm_both", "u_piece"]] },
  ],
  cleaning: [
    { title: "g_cleaning", sub: "g_cleaning_sub", rows: [["clean_m2", "u_m2"], ["clean_min", "u_order"]] },
    { title: "g_windows", sub: "g_windows_sub", rows: [["win_small", "u_win"], ["win_single", "u_win"], ["win_standard", "u_win"], ["win_triple", "u_win"], ["win_muntin", "u_win"], ["win_floor", "u_win"], ["win_patio", "u_door"], ["win_glass_door", "u_door"], ["win_large", "u_unit"], ["win_roof", "u_win"], ["win_special", "u_win"], ["win_shop", "u_unit"], ["win_conservatory", "u_unit"]] },
  ],
  disposal: [
    {
      title: "g_disposal",
      sub: "g_disposal_sub",
      rows: [["disp_large_furniture", "u_piece"], ["disp_small_furniture", "u_piece"], ["disp_large_electronics", "u_piece"], ["disp_small_electronics", "u_piece"], ["disp_min", "u_order"]],
    },
  ],
  general: [
    { title: "g_surcharge", sub: "g_surcharge_sub", rows: [["sat_move", "u_job"], ["sat_other", "u_job"], ["holiday", "u_job"]], surcharge: true },
    { title: "g_addons", sub: "g_addons_sub", rows: [["parking_zone", "u_zone"], ["transport_insurance", "u_order"]] },
    { title: "g_terms", sub: "g_terms_sub", rows: [["deposit_percent", "u_percent"]], percent: true },
  ],
};

const BUILTIN = ["moving", "cleaning", "renovation", "disposal"] as const;
const HOLIDAY_REF = "holidayDates";
const DECIMAL = /^\d+(\.\d{1,2})?$/;
const show = (value: string) => String(Number.parseFloat(value));
const clean = (raw: string) => raw.trim().replace(",", ".");

const card: CSSProperties = { background: "#ffffff", border: "1px solid #e3e5de", borderRadius: 10, padding: "22px 24px", boxShadow: "0 12px 36px #202a2308" };
const input: CSSProperties = { height: 38, padding: "0 10px", border: "1px solid #cfd3cb", borderRadius: 6, background: "#ffffff", fontSize: 13, minWidth: 0 };
const ROW_COLUMNS = "minmax(160px,2fr) 130px 170px minmax(120px,1.4fr) 64px 40px";

interface Rate {
  key: string;
  value: string;
}

type ListedItem = PriceItem & { published: boolean; edited: boolean };
type ItemDraft = Omit<PriceItem, "id"> | { deleted: true };
const isDeleted = (value: unknown): value is { deleted: true } => Boolean(value && typeof value === "object" && "deleted" in value);

export default function PricingPage() {
  const { sdk, can } = useApi();
  const { locale } = useI18n();
  const tx = useText(TEXT);
  const sx = useText(SERVICE_TEXT);
  const drafts = useDrafts("pricing");
  const itemDrafts = useDrafts("price-items");
  const mayWrite = can("pricing.write");
  const [tab, setTab] = useState<string>("moving");

  const data = useQuery({
    queryKey: ["admin", "pricing"],
    queryFn: () => sdk.http.get<{ rates: Rate[]; holidayDates: string[] }>("/api/pricing"),
  });
  const itemsQuery = useQuery({
    queryKey: ["admin", "pricing", "items"],
    queryFn: () => sdk.http.get<{ items: PriceItem[] }>("/api/pricing/items"),
  });
  const services = useQuery({
    queryKey: ["admin", "services", "public"],
    queryFn: () => sdk.http.get<{ services: CatalogService[] }>("/api/services").catch(() => ({ services: [] })),
    staleTime: 60_000,
  });

  const live = useMemo(() => new Map((data.data?.rates ?? []).map((rate) => [rate.key, rate.value])), [data.data]);

  const [typed, setTyped] = useState<Record<string, string>>({});
  const [newDate, setNewDate] = useState("");
  const [failed, setFailed] = useState(false);

  useEffect(() => setTyped({}), [data.data]);

  const fieldValue = (key: string) => typed[key] ?? show(drafts.value(key, live.get(key) ?? "0"));
  const invalid = (key: string) => !DECIMAL.test(clean(fieldValue(key)));

  const commit = async (key: string) => {
    const raw = typed[key];
    if (raw === undefined) return;
    const value = clean(raw);
    if (!DECIMAL.test(value)) return;
    setFailed(false);
    try {
      const current = live.get(key) ?? "0";
      if (Number.parseFloat(value) === Number.parseFloat(current)) {
        if (drafts.edited(key)) await drafts.revert(key);
      } else {
        await drafts.set(key, Number.parseFloat(value).toFixed(2));
      }
      setTyped((state) => {
        if (state[key] !== raw) return state;
        const next = { ...state };
        delete next[key];
        return next;
      });
    } catch {
      setFailed(true);
    }
  };

  const holidays = drafts.value<string[]>(HOLIDAY_REF, data.data?.holidayDates ?? []).slice().sort();
  const setHolidays = async (next: string[]) => {
    setFailed(false);
    try {
      const sorted = [...new Set(next)].sort();
      if (sorted.join() === (data.data?.holidayDates ?? []).slice().sort().join()) await drafts.revert(HOLIDAY_REF);
      else await drafts.set(HOLIDAY_REF, sorted);
    } catch {
      setFailed(true);
    }
  };

  const items = useMemo(() => {
    const liveItems = itemsQuery.data?.items ?? [];
    const byId = new Map(liveItems.map((item) => [item.id, item]));
    const ids = [...new Set([...liveItems.map((item) => item.id), ...itemDrafts.drafts.keys()])];
    const out: ListedItem[] = [];
    for (const id of ids) {
      const draft = itemDrafts.drafts.get(id) as ItemDraft | undefined;
      const base = byId.get(id);
      if (isDeleted(draft)) continue;
      if (draft) out.push({ ...draft, id, published: Boolean(base), edited: true });
      else if (base) out.push({ ...base, published: true, edited: false });
    }
    return out.sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name));
  }, [itemsQuery.data, itemDrafts.drafts]);

  const saveItem = async (item: ListedItem, patch: Partial<Omit<PriceItem, "id">>) => {
    setFailed(false);
    const next = { service: item.service, group: item.group, name: item.name, amount: item.amount, unit: item.unit, note: item.note, isActive: item.isActive, sortOrder: item.sortOrder, ...patch };
    try {
      await itemDrafts.set(item.id, next);
    } catch {
      setFailed(true);
    }
  };

  const removeItem = async (item: ListedItem) => {
    if (!window.confirm(tx("deleteConfirm"))) return;
    setFailed(false);
    try {
      if (item.published) await itemDrafts.set(item.id, { deleted: true });
      else await itemDrafts.revert(item.id);
    } catch {
      setFailed(true);
    }
  };

  const addItem = async (service: string, group: PriceGroup, name: string, amount: string, unit: PriceUnit) => {
    setFailed(false);
    const sortOrder = items.filter((item) => item.service === service).reduce((max, item) => Math.max(max, item.sortOrder), 0) + 1;
    try {
      await itemDrafts.set(crypto.randomUUID(), { service, group, name, amount: Number.parseFloat(amount).toFixed(2), unit, note: null, isActive: true, sortOrder });
      return true;
    } catch {
      setFailed(true);
      return false;
    }
  };

  const custom = (services.data?.services ?? []).filter((service) => !service.isBuiltin);
  const tabs: { key: string; label: string }[] = [
    ...BUILTIN.map((key) => ({ key, label: sx(key) })),
    ...custom.map((service) => ({ key: service.key, label: textAny(service.name, locale) || service.key })),
    { key: "general", label: tx("tabGeneral") },
  ];

  const rateGroups = RATE_GROUPS[tab] ?? [];
  const isService = tab !== "general";

  return (
    <AdminShell view="pricing">
      <section style={{ display: "flex", flexDirection: "column", gap: 18 }}>
        <div>
          <h1 style={{ fontSize: 30, fontWeight: 600, letterSpacing: "var(--a-ls-h1)", lineHeight: 1.2 }}>{tx("priceTitle")}</h1>
          <p style={{ color: "#686c65", fontSize: 13, marginTop: 6, maxWidth: 760 }}>
            {tx("priceSub")} {tx("vatInSettings")}
          </p>
        </div>

        <nav aria-label={tx("servicesLabel")} style={{ display: "flex", gap: 4, padding: 4, background: "#f1f3f0", border: "1px solid #e3e5de", borderRadius: 10, flexWrap: "wrap", alignSelf: "flex-start" }}>
          {tabs.map((entry) => {
            const on = entry.key === tab;
            const count = entry.key === "general" ? 0 : items.filter((item) => item.service === entry.key).length;
            return (
              <button
                key={entry.key}
                type="button"
                aria-current={on ? "page" : undefined}
                onClick={() => setTab(entry.key)}
                style={{ display: "inline-flex", alignItems: "center", gap: 7, minHeight: 36, padding: "0 16px", border: 0, borderRadius: 7, fontSize: 13, fontWeight: 600, background: on ? "#ffffff" : "transparent", color: on ? "#1d2220" : "#5d635f", boxShadow: on ? "0 1px 3px #202a2318" : "none" }}
              >
                {entry.label}
                {count ? <span style={{ fontSize: 11, color: "#686c65" }}>{count}</span> : null}
              </button>
            );
          })}
        </nav>

        {data.isError || itemsQuery.isError ? <div role="alert" className="a-note is-error">{tx("loadFailed")}</div> : null}
        {failed ? <div role="alert" className="a-note is-error">{tx("saveFailed")}</div> : null}

        {isService ? (
          <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
            <h2 style={{ fontSize: 19, fontWeight: 650 }}>{tx("siteRates")}</h2>
            <p style={{ fontSize: 12.5, color: "#686c65" }}>{tx("siteRatesSub")}</p>
          </div>
        ) : null}

        {isService && rateGroups.length === 0 ? (
          <div style={{ ...card, padding: "16px 20px", display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap", fontSize: 13, color: "#4a514d" }}>
            <span style={{ flex: 1, minWidth: 220 }}>{tab === "disposal" ? tx("disposalNote") : tx("noSiteRates")}</span>
            {tab === "disposal" ? (
              <Link href={`/${locale}${ADMIN_PATHS.catalog}`} className="a-btn is-sm is-ghost">
                {tx("openCatalog")}
              </Link>
            ) : null}
          </div>
        ) : null}

        {rateGroups.map((group) => (
          <div key={group.title} style={card}>
            <div style={{ display: "flex", flexDirection: "column", gap: 3, marginBottom: 16 }}>
              <h3 style={{ fontSize: 16, fontWeight: 600 }}>{tx(group.title)}</h3>
              <p style={{ fontSize: 12.5, color: "#686c65" }}>{tx(group.sub)}</p>
            </div>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill,minmax(240px,1fr))", gap: "14px 16px" }}>
              {group.rows.map(([key, unit]) => {
                const bad = invalid(key);
                return (
                  <label key={key} style={{ display: "flex", flexDirection: "column", gap: 6, minWidth: 0 }}>
                    <span style={{ fontSize: 12, fontWeight: 600 }}>{tx(key as Key)}</span>
                    <span
                      style={{
                        display: "flex",
                        alignItems: "center",
                        height: 41,
                        border: `1px solid ${bad ? "#d71635" : "#cfd3cb"}`,
                        borderRadius: 6,
                        background: drafts.edited(key) ? "#fffbea" : "#ffffff",
                        overflow: "hidden",
                        direction: "ltr",
                      }}
                    >
                      <span style={{ paddingLeft: 12, color: "#686c65", fontSize: 13 }}>{group.percent ? "%" : "€"}</span>
                      <input
                        value={data.isLoading ? "" : fieldValue(key)}
                        inputMode="decimal"
                        readOnly={!mayWrite}
                        aria-label={tx(key as Key)}
                        aria-invalid={bad}
                        onChange={(event) => setTyped((state) => ({ ...state, [key]: event.target.value }))}
                        onBlur={() => void commit(key)}
                        onKeyDown={(event) => {
                          if (event.key === "Enter") (event.target as HTMLInputElement).blur();
                        }}
                        style={{ flex: 1, minWidth: 0, height: "100%", border: 0, padding: "0 8px", background: "transparent", fontSize: 14, fontWeight: 600, fontVariantNumeric: "tabular-nums", boxShadow: "none" }}
                      />
                      <span style={{ height: "100%", display: "flex", alignItems: "center", padding: "0 12px", borderLeft: "1px solid #e3e5de", background: "#fafaf7", color: "#686c65", fontSize: 12, whiteSpace: "nowrap" }}>
                        {tx(unit)}
                      </span>
                    </span>
                    {bad ? <small style={{ color: "#d71635", fontSize: 11.5 }}>{tx("invalid")}</small> : null}
                  </label>
                );
              })}
            </div>

            {group.surcharge ? (
              <div style={{ marginTop: 20, paddingTop: 16, borderTop: "1px solid #eef0ea", display: "flex", flexDirection: "column", gap: 10 }}>
                <b style={{ fontSize: 12, fontWeight: 600 }}>{tx("holidays")}</b>
                <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                  {holidays.map((day) => (
                    <span key={day} style={{ display: "inline-flex", alignItems: "center", gap: 4, paddingBlock: 5, paddingInline: "10px 4px", border: "1px solid #e3e5de", borderRadius: 6, background: "#ffffff", fontSize: 12 }}>
                      {formatDate(day, locale, { weekday: "short", day: "numeric", month: "short", year: "numeric" })}
                      {mayWrite ? (
                        <button
                          type="button"
                          aria-label={tx("remove")}
                          onClick={() => void setHolidays(holidays.filter((d) => d !== day))}
                          className="a-holiday-x"
                          style={{ width: 22, height: 22, display: "grid", placeItems: "center", border: 0, borderRadius: 4, background: "transparent", color: "#686c65", padding: 0 }}
                        >
                          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden="true">
                            <path d="M18 6 6 18M6 6l12 12" />
                          </svg>
                        </button>
                      ) : null}
                    </span>
                  ))}
                </div>
                {mayWrite ? (
                  <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                    <input type="date" value={newDate} aria-label={tx("addDate")} onChange={(event) => setNewDate(event.target.value)} style={{ ...input, height: 41 }} />
                    <button
                      type="button"
                      disabled={!newDate}
                      onClick={() => {
                        void setHolidays([...holidays, newDate]);
                        setNewDate("");
                      }}
                      style={{ display: "inline-flex", alignItems: "center", gap: 7, minHeight: 41, padding: "0 14px", border: "1px solid #d71635", borderRadius: 6, background: "#ffffff", color: "#252b28", fontSize: 12, fontWeight: 550 }}
                    >
                      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true">
                        <path d="M12 5v14M5 12h14" />
                      </svg>
                      {tx("addDate")}
                    </button>
                  </div>
                ) : null}
              </div>
            ) : null}
          </div>
        ))}

        {isService ? (
          <>
            <div style={{ display: "flex", flexDirection: "column", gap: 4, marginTop: 8 }}>
              <h2 style={{ fontSize: 19, fontWeight: 650 }}>{tx("teamList")}</h2>
              <p style={{ fontSize: 12.5, color: "#686c65", maxWidth: 760 }}>{tx("teamListSub")}</p>
            </div>
            {PRICE_GROUPS.map((group) => (
              <PriceGroupCard
                key={`${tab}-${group}`}
                group={group}
                items={items.filter((item) => item.service === tab && item.group === group)}
                mayWrite={mayWrite}
                loading={itemsQuery.isLoading}
                onSave={saveItem}
                onRemove={removeItem}
                onAdd={(name, amount, unit) => addItem(tab, group, name, amount, unit)}
              />
            ))}
          </>
        ) : null}
      </section>
    </AdminShell>
  );
}

function PriceGroupCard({
  group,
  items,
  mayWrite,
  loading,
  onSave,
  onRemove,
  onAdd,
}: {
  group: PriceGroup;
  items: ListedItem[];
  mayWrite: boolean;
  loading: boolean;
  onSave: (item: ListedItem, patch: Partial<Omit<PriceItem, "id">>) => Promise<void>;
  onRemove: (item: ListedItem) => Promise<void>;
  onAdd: (name: string, amount: string, unit: PriceUnit) => Promise<boolean>;
}) {
  const tx = useText(TEXT);
  const px = useText(PRICE_TEXT);
  const [name, setName] = useState("");
  const [amount, setAmount] = useState("");
  const [unit, setUnit] = useState<PriceUnit>(defaultUnit(group));
  const [error, setError] = useState(false);

  const add = async () => {
    const value = clean(amount);
    if (!name.trim() || !DECIMAL.test(value)) {
      setError(true);
      return;
    }
    setError(false);
    if (await onAdd(name.trim(), value, unit)) {
      setName("");
      setAmount("");
    }
  };

  const unitSelect = (value: PriceUnit, onChange: (next: PriceUnit) => void, disabled: boolean) => (
    <select
      value={value}
      disabled={disabled}
      aria-label={tx("colUnit")}
      onChange={(event) => {
        const next = PRICE_UNITS.find((entry) => entry === event.target.value);
        if (next) onChange(next);
      }}
      style={{ ...input, width: "100%" }}
    >
      {PRICE_UNITS.map((entry) => (
        <option key={entry} value={entry}>
          {px(`pu_${entry}`)}
        </option>
      ))}
    </select>
  );

  return (
    <div style={{ ...card, padding: 0, overflow: "hidden" }}>
      <div style={{ padding: "18px 22px 12px", display: "flex", flexDirection: "column", gap: 3 }}>
        <h3 style={{ fontSize: 15.5, fontWeight: 600 }}>{px(`pg_${group}`)}</h3>
        <p style={{ fontSize: 12.5, color: "#686c65" }}>{tx(`pg_${group}_sub`)}</p>
      </div>
      <div style={{ overflowX: "auto" }}>
        <div style={{ minWidth: 720 }}>
          <div style={{ display: "grid", gridTemplateColumns: ROW_COLUMNS, gap: 10, padding: "8px 22px", background: "#fafaf7", borderBlock: "1px solid #eef0ea", fontSize: 11, fontWeight: 650, color: "#686c65" }}>
            <span>{tx("colName")}</span>
            <span>{tx("colAmount")}</span>
            <span>{tx("colUnit")}</span>
            <span>{tx("colNote")}</span>
            <span>{tx("colActive")}</span>
            <span />
          </div>
          {loading ? (
            <div style={{ padding: "14px 22px" }}>
              <div className="a-skel" style={{ height: 30, borderRadius: 6 }} />
            </div>
          ) : items.length === 0 ? (
            <p style={{ padding: "14px 22px", fontSize: 12.5, color: "#686c65" }}>{tx("emptyGroup")}</p>
          ) : (
            items.map((item) => (
              <div
                key={`${item.id}-${item.name}-${item.amount}-${item.note ?? ""}`}
                style={{ display: "grid", gridTemplateColumns: ROW_COLUMNS, gap: 10, alignItems: "center", padding: "8px 22px", borderBottom: "1px solid #f1f3ee", background: item.edited ? "#fffdf2" : "#ffffff", opacity: item.isActive ? 1 : 0.6 }}
              >
                <input
                  defaultValue={item.name}
                  readOnly={!mayWrite}
                  aria-label={tx("colName")}
                  maxLength={120}
                  onBlur={(event) => {
                    const value = event.target.value.trim();
                    if (value && value !== item.name) void onSave(item, { name: value });
                    else event.target.value = item.name;
                  }}
                  style={{ ...input, width: "100%", fontWeight: 600 }}
                />
                <span style={{ display: "flex", alignItems: "center", border: "1px solid #cfd3cb", borderRadius: 6, height: 38, overflow: "hidden", direction: "ltr" }}>
                  <span style={{ paddingLeft: 10, color: "#686c65", fontSize: 12.5 }}>{item.unit === "percent" ? "%" : "€"}</span>
                  <input
                    defaultValue={show(item.amount)}
                    inputMode="decimal"
                    readOnly={!mayWrite}
                    aria-label={tx("colAmount")}
                    onBlur={(event) => {
                      const value = clean(event.target.value);
                      if (DECIMAL.test(value) && Number.parseFloat(value) !== Number.parseFloat(item.amount)) void onSave(item, { amount: Number.parseFloat(value).toFixed(2) });
                      else event.target.value = show(item.amount);
                    }}
                    style={{ flex: 1, minWidth: 0, border: 0, height: "100%", padding: "0 8px", fontSize: 13.5, fontWeight: 600, fontVariantNumeric: "tabular-nums", boxShadow: "none" }}
                  />
                </span>
                {unitSelect(item.unit, (next) => void onSave(item, { unit: next }), !mayWrite)}
                <input
                  defaultValue={item.note ?? ""}
                  readOnly={!mayWrite}
                  placeholder={tx("notePh")}
                  aria-label={tx("colNote")}
                  maxLength={300}
                  onBlur={(event) => {
                    const value = event.target.value.trim();
                    if (value !== (item.note ?? "")) void onSave(item, { note: value || null });
                  }}
                  style={{ ...input, width: "100%" }}
                />
                <button type="button" role="switch" aria-checked={item.isActive} aria-label={tx("colActive")} disabled={!mayWrite} className="a-switch is-green" onClick={() => void onSave(item, { isActive: !item.isActive })} />
                {mayWrite ? (
                  <button type="button" aria-label={tx("remove")} onClick={() => void onRemove(item)} style={{ width: 34, height: 34, display: "grid", placeItems: "center", border: "1px solid #e3e5de", borderRadius: 6, background: "#ffffff", color: "#686c65" }}>
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
                      <path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6" />
                    </svg>
                  </button>
                ) : (
                  <span />
                )}
              </div>
            ))
          )}
        </div>
      </div>
      {mayWrite ? (
        <div style={{ display: "flex", flexWrap: "wrap", gap: 10, alignItems: "center", padding: "12px 22px 16px", background: "#fcfcfa", borderTop: "1px solid #f1f3ee" }}>
          <input value={name} onChange={(event) => setName(event.target.value)} placeholder={tx("namePh")} aria-label={tx("colName")} maxLength={120} style={{ ...input, flex: "2 1 200px" }} />
          <input value={amount} onChange={(event) => setAmount(event.target.value)} inputMode="decimal" placeholder="0.00" aria-label={tx("colAmount")} style={{ ...input, flex: "0 1 120px", direction: "ltr" }} />
          <span style={{ flex: "0 1 190px" }}>{unitSelect(unit, setUnit, false)}</span>
          <button
            type="button"
            onClick={() => void add()}
            style={{ display: "inline-flex", alignItems: "center", justifyContent: "center", gap: 7, height: 38, padding: "0 14px", border: "1px solid #d71635", borderRadius: 6, background: "#ffffff", color: "#252b28", fontSize: 12.5, fontWeight: 600, whiteSpace: "nowrap" }}
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true">
              <path d="M12 5v14M5 12h14" />
            </svg>
            {tx("addPrice")}
          </button>
          {error ? <small style={{ flexBasis: "100%", color: "#d71635", fontSize: 11.5 }}>{tx("needName")}</small> : null}
        </div>
      ) : null}
    </div>
  );
}
