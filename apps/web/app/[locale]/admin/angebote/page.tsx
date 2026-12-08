"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";

import { AdminShell, useToast } from "@/app/components/admin/AdminShell";
import { DateRangePicker, inDayRange, type DayRange } from "@/app/components/admin/DateRange";
import { ExportButton } from "@/app/components/admin/ExportButton";
import { FilterBar, FilterSelect, SearchField, matchesText } from "@/app/components/admin/FilterSelect";
import { SERVICE_TEXT, dateTag, dayKey, euroDe, money } from "@/lib/admin/format";
import { ADMIN_PATHS } from "@/lib/admin/nav";
import { defineText, useText } from "@/lib/admin/text";
import { useDocumentExport } from "@/lib/admin/document-export";
import { ApiError, useApi } from "@/lib/api";
import { LOCALE_META } from "@/lib/i18n/config";
import { useI18n } from "@/lib/i18n/provider";
import { logoSrc } from "@/lib/site/defaults";

import { BookingEditor, BookingServices, bookingPlan, chosenServices, mainService, useBookingSetup, type BookingSetup } from "./BookingDetails";
import css from "./page.module.css";
import { splitName } from "@/lib/name";

/**
 * Quotes & site visits, as the admin prototype runs them: every hand-priced
 * request from first contact to the customer's answer. KPIs, status tabs, the
 * list beside the open quote with its stepper, the customer, the site visit,
 * the priced lines (a description and a net price each) with net, VAT and total, and the actions — send (emails the
 * customer), accepted (books a confirmed order), declined, reopen, print the
 * German Angebot, delete.
 *
 * Every edit saves at once (on leaving a field), as the prototype's do.
 */

const TEXT = defineText({
  title: { de: "Angebote & Besichtigungen", en: "Quotes & site visits", ar: "عروض الأسعار والمعاينات", tr: "Teklifler ve keşifler" },
  sub: {
    de: "Jede Anfrage vom ersten Kontakt bis zur Zusage des Kunden: Besichtigung vereinbaren, den Auftrag Position für Position kalkulieren und das Angebot senden.",
    en: "Every request from first contact to the customer’s approval: book the site visit, price the job line by line and send the quote.",
    ar: "تابع كل استفسار من أول تواصل حتى موافقة الزبون: حدّد موعد المعاينة، وسعّر العمل بنداً بنداً، ثم أرسل عرض السعر.",
    tr: "İlk temastan müşteri onayına kadar her talep: keşif randevusunu planlayın, işi kalem kalem fiyatlandırın ve teklifi gönderin.",
  },
  newQuote: { de: "Neues Angebot", en: "New quote", ar: "عرض سعر جديد", tr: "Yeni teklif" },
  kOpen: { de: "Angebote ohne Antwort", en: "Quotes waiting for an answer", ar: "عروض بانتظار الرد", tr: "Yanıt bekleyen teklifler" },
  kVisits: { de: "Besichtigungen in den nächsten 7 Tagen", en: "Site visits in the next 7 days", ar: "معاينات خلال الأيام الـ7 القادمة", tr: "Önümüzdeki 7 gündeki keşifler" },
  kRate: { de: "Annahmequote", en: "Acceptance rate", ar: "نسبة القبول", tr: "Kabul oranı" },
  all: { de: "Alle offenen", en: "All open", ar: "كل العروض المفتوحة", tr: "Tüm açık" },
  fStatus: { de: "Status", en: "Status", ar: "الحالة", tr: "Durum" },
  fType: { de: "Art", en: "Type", ar: "النوع", tr: "Tür" },
  fTypeAll: { de: "Alle Arten", en: "All types", ar: "كل الأنواع", tr: "Tüm türler" },
  fSearch: { de: "Nummer, Name, Firma, E-Mail oder Adresse", en: "Number, name, company, email or address", ar: "الرقم أو الاسم أو الشركة أو البريد أو العنوان", tr: "Numara, ad, şirket, e-posta veya adres" },
  fNone: { de: "Kein Angebot passt zu diesen Filtern.", en: "No quote matches these filters.", ar: "لا يوجد عرض يطابق هذه الفلاتر.", tr: "Bu filtrelere uyan teklif yok." },
  s_request: { de: "Anfrage", en: "Request", ar: "استفسار", tr: "Talep" },
  s_visit: { de: "Besichtigung", en: "Site visit", ar: "معاينة", tr: "Keşif" },
  s_sent: { de: "Angebot gesendet", en: "Quote sent", ar: "أُرسل العرض", tr: "Teklif gönderildi" },
  s_accepted: { de: "Angenommen", en: "Accepted", ar: "مقبول", tr: "Kabul edildi" },
  s_declined: { de: "Abgelehnt", en: "Declined", ar: "مرفوض", tr: "Reddedildi" },
  visitOn: { de: "Besichtigung", en: "Visit", ar: "معاينة", tr: "Keşif" },
  unnamed: { de: "Neuer Kunde", en: "New customer", ar: "زبون جديد", tr: "Yeni müşteri" },
  src_website: { de: "Über die Website", en: "From the website", ar: "من الموقع", tr: "Web sitesinden" },
  src_phone: { de: "Telefonisch", en: "By phone", ar: "عبر الهاتف", tr: "Telefonla" },
  src_team: { de: "Vom Team angelegt", en: "Added by the team", ar: "أضافه الفريق", tr: "Ekip tarafından eklendi" },
  customer: { de: "Kunde", en: "Customer", ar: "الزبون", tr: "Müşteri" },
  name: { de: "Name", en: "Name", ar: "الاسم", tr: "Ad" },
  firstName: { de: "Vorname", en: "First name", ar: "الاسم الأول", tr: "Ad" },
  lastName: { de: "Nachname", en: "Last name", ar: "الكنية", tr: "Soyad" },
  email: { de: "E-Mail", en: "Email", ar: "البريد الإلكتروني", tr: "E-posta" },
  phone: { de: "Telefon", en: "Phone", ar: "الهاتف", tr: "Telefon" },
  addr: { de: "Adresse", en: "Address", ar: "العنوان", tr: "Adres" },
  needs: { de: "Was der Kunde braucht", en: "What the customer needs", ar: "ما يحتاجه الزبون", tr: "Müşterinin ihtiyacı" },
  visit: { de: "Besichtigung", en: "Site visit", ar: "المعاينة", tr: "Keşif" },
  vDate: { de: "Datum", en: "Date", ar: "التاريخ", tr: "Tarih" },
  vTime: { de: "Uhrzeit", en: "Time", ar: "الوقت", tr: "Saat" },
  vWho: { de: "Wer besichtigt", en: "Who visits", ar: "من يقوم بالمعاينة", tr: "Keşfi kim yapacak" },
  vOther: { de: "Jemand anderes …", en: "Someone else…", ar: "شخص آخر…", tr: "Başka biri…" },
  vNote: { de: "Hinweis zur Besichtigung", en: "Note for the visit", ar: "ملاحظة للمعاينة", tr: "Keşif notu" },
  unassigned: { de: "Nicht zugewiesen", en: "Not assigned", ar: "غير معيّن", tr: "Atanmadı" },
  lines: { de: "Angebot", en: "Quote", ar: "عرض السعر", tr: "Teklif" },
  lD: { de: "Beschreibung", en: "Description", ar: "الوصف", tr: "Açıklama" },
  lP: { de: "Preis (netto)", en: "Price (net)", ar: "السعر (صافٍ)", tr: "Fiyat (net)" },
  addLine: { de: "Position hinzufügen", en: "Add line", ar: "إضافة بند", tr: "Kalem ekle" },
  removeLine: { de: "Position entfernen", en: "Remove line", ar: "حذف البند", tr: "Kalemi kaldır" },
  noLines: { de: "Positionen und Preise nach der Besichtigung eintragen.", en: "Add the items and prices after the site visit.", ar: "أضف البنود والأسعار بعد المعاينة.", tr: "Kalemleri ve fiyatları keşiften sonra ekleyin." },
  net: { de: "Netto", en: "Net", ar: "المبلغ الصافي", tr: "Net" },
  vat: { de: "USt. {n} %", en: "VAT {n} %", ar: "ضريبة القيمة المضافة {n}%", tr: "KDV %{n}" },
  gross: { de: "Gesamt", en: "Total", ar: "الإجمالي", tr: "Toplam" },
  valid: { de: "Gültig bis", en: "Valid until", ar: "صالح حتى", tr: "Geçerlilik tarihi" },
  send: { de: "Angebot senden", en: "Send quote", ar: "إرسال العرض", tr: "Teklifi gönder" },
  resend: { de: "Erneut senden", en: "Send again", ar: "إعادة الإرسال", tr: "Tekrar gönder" },
  print: { de: "Drucken / PDF", en: "Print / PDF", ar: "طباعة / PDF", tr: "Yazdır / PDF" },
  accept: { de: "Kunde hat angenommen", en: "Customer accepted", ar: "وافق الزبون", tr: "Müşteri kabul etti" },
  decline: { de: "Kunde hat abgelehnt", en: "Customer declined", ar: "رفض الزبون", tr: "Müşteri reddetti" },
  reopen: { de: "Wieder öffnen", en: "Reopen", ar: "إعادة فتح", tr: "Yeniden aç" },
  openOrder: { de: "Auftrag öffnen", en: "Open booking", ar: "فتح الطلب", tr: "Siparişi aç" },
  remove: { de: "Angebot löschen", en: "Delete quote", ar: "حذف العرض", tr: "Teklifi sil" },
  removeQ: { de: "Dieses Angebot löschen?", en: "Delete this quote?", ar: "هل تريد حذف هذا العرض؟", tr: "Bu teklif silinsin mi?" },
  sentOn: { de: "Gesendet am", en: "Sent", ar: "أُرسل في", tr: "Gönderildi" },
  fromLead: { de: "Aus einer Website-Nachricht", en: "From a website message", ar: "من رسالة على الموقع", tr: "Bir web sitesi mesajından" },
  created: { de: "Angebot aus der Nachricht erstellt.", en: "Quote created from the message.", ar: "تم إنشاء عرض من الرسالة.", tr: "Mesajdan teklif oluşturuldu." },
  needDate: { de: "Wählen Sie zuerst ein Datum für die Besichtigung.", en: "Choose a date for the visit first.", ar: "اختر تاريخ المعاينة أولاً.", tr: "Önce keşif için bir tarih seçin." },
  needLines: { de: "Fügen Sie vor dem Senden mindestens eine Position hinzu.", en: "Add at least one line before sending.", ar: "أضف بنداً واحداً على الأقل قبل الإرسال.", tr: "Göndermeden önce en az bir kalem ekleyin." },
  needEmail: { de: "Tragen Sie zuerst die E-Mail des Kunden ein.", en: "Add the customer’s email first.", ar: "أضف بريد الزبون أولاً.", tr: "Önce müşterinin e-postasını ekleyin." },
  sentT: { de: "Angebot an {email} gesendet.", en: "Quote sent to {email}.", ar: "تم إرسال العرض إلى {email}.", tr: "Teklif {email} adresine gönderildi." },
  orderT: { de: "Angebot angenommen. Auftrag {r} angelegt.", en: "Quote accepted. Booking {r} created.", ar: "تم قبول العرض وإنشاء الطلب {r}.", tr: "Teklif kabul edildi. {r} siparişi oluşturuldu." },
  declinedT: { de: "Angebot als abgelehnt markiert.", en: "Quote marked as declined.", ar: "تم تسجيل العرض كمرفوض.", tr: "Teklif reddedildi olarak işaretlendi." },
  reopenedT: { de: "Angebot wieder geöffnet.", en: "Quote reopened.", ar: "تمت إعادة فتح العرض.", tr: "Teklif yeniden açıldı." },
  deletedT: { de: "Angebot gelöscht.", en: "Quote deleted.", ar: "تم حذف العرض.", tr: "Teklif silindi." },
  select: { de: "Wählen Sie ein Angebot aus, um es zu öffnen.", en: "Choose a quote to open it.", ar: "اختر عرضاً لفتحه.", tr: "Açmak için bir teklif seçin." },
  none: { de: "Hier sind keine Angebote.", en: "No quotes here.", ar: "لا توجد عروض هنا.", tr: "Burada teklif yok." },
  popup: { de: "Erlauben Sie Pop-ups, um das PDF zu laden.", en: "Allow pop-ups to download the PDF.", ar: "اسمح بالنوافذ المنبثقة لتحميل ملف PDF.", tr: "PDF'i indirmek için açılır pencerelere izin verin." },
  loadFailed: { de: "Die Angebote konnten nicht geladen werden.", en: "The quotes could not be loaded.", ar: "تعذّر تحميل العروض.", tr: "Teklifler yüklenemedi." },
  failed: { de: "Das hat nicht geklappt. Bitte erneut versuchen.", en: "That didn't work. Please try again.", ar: "لم تنجح العملية. حاول مرة أخرى.", tr: "Olmadı. Lütfen tekrar deneyin." },
  newPrivate: { de: "Angebot für Privatkunden", en: "Individual quote", ar: "عرض فردي", tr: "Bireysel teklif" },
  newBusiness: { de: "Angebot für Firmen", en: "Company quote", ar: "عرض شركة", tr: "Şirket teklifi" },
  newPrivateHint: { de: "Für eine einzelne Person", en: "For one person", ar: "لشخص واحد", tr: "Tek bir kişi için" },
  newBusinessHint: { de: "Mit Firmendaten und Firmen-PDF", en: "With company details and a company PDF", ar: "مع بيانات الشركة وملف معلوماتها", tr: "Şirket bilgileri ve şirket PDF'i ile" },
  t_private: { de: "Privat", en: "Individual", ar: "فردي", tr: "Bireysel" },
  t_business: { de: "Firma", en: "Company", ar: "شركة", tr: "Şirket" },
  typeLabel: { de: "Angebotsart", en: "Quote type", ar: "نوع العرض", tr: "Teklif türü" },
  companySection: { de: "Firma", en: "Company", ar: "الشركة", tr: "Şirket" },
  companyName: { de: "Firmenname", en: "Company name", ar: "اسم الشركة", tr: "Şirket adı" },
  contact: { de: "Ansprechpartner", en: "Contact person", ar: "الشخص المسؤول", tr: "İlgili kişi" },
  files: { de: "Dateien", en: "Files", ar: "الملفات", tr: "Dosyalar" },
  companyFile: { de: "Firmeninformationen (PDF)", en: "Company information (PDF)", ar: "ملف معلومات الشركة (PDF)", tr: "Şirket bilgileri (PDF)" },
  attachments: { de: "Anhänge zum Angebot (PDF)", en: "Quote attachments (PDF)", ar: "مرفقات العرض (PDF)", tr: "Teklif ekleri (PDF)" },
  upload: { de: "PDF hochladen", en: "Upload PDF", ar: "رفع ملف PDF", tr: "PDF yükle" },
  replace: { de: "Ersetzen", en: "Replace", ar: "استبدال", tr: "Değiştir" },
  uploading: { de: "Wird hochgeladen …", en: "Uploading…", ar: "جارٍ الرفع…", tr: "Yükleniyor…" },
  openFile: { de: "Öffnen", en: "Open", ar: "فتح", tr: "Aç" },
  removeFile: { de: "Datei entfernen", en: "Remove file", ar: "حذف الملف", tr: "Dosyayı kaldır" },
  removeFileQ: { de: "Diese Datei löschen?", en: "Delete this file?", ar: "هل تريد حذف هذا الملف؟", tr: "Bu dosya silinsin mi?" },
  noFile: { de: "Noch keine Datei.", en: "No file yet.", ar: "لا يوجد ملف بعد.", tr: "Henüz dosya yok." },
  onlyPdf: { de: "Nur PDF-Dateien sind möglich.", en: "Only PDF files can be added.", ar: "يمكن رفع ملفات PDF فقط.", tr: "Yalnızca PDF dosyaları eklenebilir." },
  tooBig: { de: "Die Datei ist größer als 10 MB.", en: "The file is larger than 10 MB.", ar: "حجم الملف أكبر من 10 ميغابايت.", tr: "Dosya 10 MB'den büyük." },
  mailFailed: { de: "Die E-Mail konnte nicht gesendet werden. Das Angebot bleibt ungesendet.", en: "The email could not be sent. The quote stays unsent.", ar: "تعذّر إرسال البريد الإلكتروني، لذلك لم يُرسَل العرض.", tr: "E-posta gönderilemedi. Teklif gönderilmemiş olarak kalıyor." },
});

type Status = "request" | "visit" | "sent" | "accepted" | "declined";
type Source = "website" | "phone" | "team";
type CustomerType = "private" | "business";
type FileKind = "company" | "attachment";

interface QuoteFile {
  id: string;
  kind: FileKind;
  name: string;
  bytes: number;
  createdAt: string;
}

interface Line {
  description: string;
  qty: number;
  unitNet: number;
}

interface Quote {
  id: string;
  number: string;
  status: Status;
  source: Source;
  customerType: CustomerType;
  customerName: string;
  customerFirstName?: string | null;
  customerLastName?: string | null;
  customerEmail: string | null;
  customerPhone: string | null;
  company: string | null;
  address: string | null;
  service: string | null;
  needs: string | null;
  booking: Record<string, unknown> | null;
  visitDate: string | null;
  visitTime: string | null;
  visitBy: string | null;
  visitNote: string | null;
  lines: Line[];
  vatRate: string;
  validUntil: string | null;
  sentAt: string | null;
  acceptedAt: string | null;
  declinedAt: string | null;
  orderId: string | null;
  leadId: string | null;
  createdAt: string;
  order: { id: string; reference: string } | null;
  lead: { id: string; kind: string } | null;
  files: QuoteFile[];
}

interface Company {
  name: string;
  legalForm: string;
  address: string;
  email: string;
  phone: string;
  website: string;
  register: string;
  vatId: string;
  taxNumber: string;
  managingDirector: string;
  iban: string;
  bic: string;
  bank: string;
  logo: string;
}

const STAGES: Status[] = ["request", "visit", "sent", "accepted"];

/** The prototype's pill colours per status: background, text. */
const ST: Record<Status, [string, string]> = {
  request: ["#fbf4e4", "#5c4a00"],
  visit: ["#eef2fb", "#3d5a99"],
  sent: ["#fff6f6", "#b7122b"],
  accepted: ["#edf5ed", "#3f705a"],
  declined: ["#f5f5f0", "#4a514d"],
};

/** The Who visits choice that switches to typing a name. */
const OTHER = "__other__";

const BUILTIN_SERVICES = ["moving", "cleaning", "renovation", "disposal"] as const;

const FILE_MAX_BYTES = 10 * 1024 * 1024;
const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000";

const r2 = (n: number) => Math.round(n * 100) / 100;
const netOf = (lines: Line[]) => lines.reduce((sum, line) => sum + line.qty * line.unitNet, 0);
const grossOf = (lines: Line[], vat: number) => r2(netOf(lines) * (1 + vat / 100));
const vatOf = (q: Quote) => Number.parseFloat(q.vatRate) || 0;

/** "3,9", "3.9" and "1.234,50" all read as the number the office meant. */
function parseNum(value: string): number {
  let s = value.trim().replace(/\s|€/g, "");
  if (s.includes(",")) s = s.replace(/\./g, "").replace(",", ".");
  const n = Number.parseFloat(s);
  return Number.isFinite(n) ? n : 0;
}

const card: CSSProperties = { background: "#ffffff", border: "1px solid #e3e5de", borderRadius: 10, boxShadow: "0 12px 36px #202a2308" };
const fieldLabel: CSSProperties = { display: "flex", flexDirection: "column", gap: 5, fontSize: 11.5, color: "#737870" };
const input: CSSProperties = { height: 38, padding: "0 10px", border: "1px solid #cfd3cb", borderRadius: 6, background: "#ffffff", fontSize: 13, color: "#252b28", minWidth: 0 };
const selectStyle: CSSProperties = { height: 38, padding: "0 8px", border: "1px solid #cfd3cb", borderRadius: 6, background: "#ffffff", fontSize: 13, color: "#252b28" };
const button: CSSProperties = { display: "inline-flex", alignItems: "center", gap: 8, minHeight: 40, padding: "0 14px", whiteSpace: "nowrap", flex: "none", border: "1px solid #cfd3cb", borderRadius: 6, background: "#ffffff", color: "#252b28", fontSize: 12, fontWeight: 600 };
const divider = <div style={{ height: 1, background: "#eceee9" }} />;

export default function QuotesPage() {
  return (
    <AdminShell view="quotes">
      <Quotes />
    </AdminShell>
  );
}

type Tab = "all" | Status;

function Quotes() {
  const { sdk, can } = useApi();
  const { locale } = useI18n();
  const tx = useText(TEXT);
  const sx = useText(SERVICE_TEXT);
  const toast = useToast();
  const queryClient = useQueryClient();
  const loc = dateTag(locale);
  const mayWrite = can("orders.write");

  const [tab, setTab] = useState<Tab>("all");
  const [typeFilter, setTypeFilter] = useState<"all" | CustomerType>("all");
  const [query, setQuery] = useState("");
  const [range, setRange] = useState<DayRange>({ from: "", to: "" });
  const [selId, setSelId] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [choosing, setChoosing] = useState(false);
  const chooser = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!choosing) return;
    const close = (event: MouseEvent) => {
      if (chooser.current && !chooser.current.contains(event.target as Node)) setChoosing(false);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setChoosing(false);
    };
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", escape);
    };
  }, [choosing]);

  const list = useQuery({
    queryKey: ["admin", "sales-quotes"],
    queryFn: () => sdk.http.get<{ quotes: Quote[] }>("/api/sales-quotes"),
    refetchInterval: 30_000,
  });
  const quotes = useMemo(() => list.data?.quotes ?? [], [list.data]);

  // The teams that can do a site visit; an empty list until fleet exists.
  const teams = useQuery({
    queryKey: ["admin", "fleet", "teams"],
    queryFn: () => sdk.http.get<{ teams: { id: string; name: string; isActive?: boolean }[] }>("/api/fleet/teams").catch(() => ({ teams: [] })),
    staleTime: 60_000,
  });

  // The services on sale: the built-in four, plus custom ones once the catalogue serves them.
  const services = useQuery({
    queryKey: ["admin", "services", "options"],
    queryFn: () =>
      sdk.http
        .get<unknown>("/api/services")
        .then((data) => {
          const rows = (Array.isArray(data) ? data : (data as { services?: unknown[] })?.services) ?? [];
          return (rows as { key?: string; name?: Record<string, string> }[])
            .filter((row) => typeof row.key === "string")
            .map((row) => ({ key: row.key!, name: row.name ?? {} }));
        })
        .catch(() => [] as { key: string; name: Record<string, string> }[]),
    staleTime: 60_000,
  });

  const serviceName = (key: string | null) => {
    if (!key) return "";
    if ((BUILTIN_SERVICES as readonly string[]).includes(key)) return sx(key as keyof typeof SERVICE_TEXT);
    const custom = services.data?.find((s) => s.key === key);
    return custom?.name[locale] || custom?.name.de || key;
  };
  const bookingSetup = useBookingSetup();
  const servicesOf = (q: Quote) => chosenServices(bookingPlan(q.booking, q.service)).map(serviceName).join(" + ");

  const setQuote = (quote: Quote) =>
    queryClient.setQueryData<{ quotes: Quote[] }>(["admin", "sales-quotes"], (current) => {
      if (!current) return { quotes: [quote] };
      const exists = current.quotes.some((row) => row.id === quote.id);
      return { quotes: exists ? current.quotes.map((row) => (row.id === quote.id ? quote : row)) : [quote, ...current.quotes] };
    });

  const select = (id: string | null) => {
    setSelId(id);
    window.history.replaceState(null, "", id ? `?id=${id}` : window.location.pathname);
  };

  // A link from the inbox opens its quote, and says so when it was just made.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const id = params.get("id");
    if (!id || selId) return;
    if (quotes.some((q) => q.id === id)) {
      setSelId(id);
      if (params.get("from") === "lead") {
        toast(tx("created"));
        window.history.replaceState(null, "", `?id=${id}`);
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [quotes]);

  const create = async (customerType: CustomerType) => {
    setChoosing(false);
    setCreating(true);
    try {
      const { quote } = await sdk.http.post<{ quote: Quote }>("/api/sales-quotes", { source: "team", customerType, service: null });
      setQuote(quote);
      setTab("all");
      select(quote.id);
    } catch {
      toast(tx("failed"));
    } finally {
      setCreating(false);
    }
  };

  const today = dayKey(new Date());
  const inWeek = dayKey(new Date(Date.now() + 7 * 864e5));
  const decided = quotes.filter((q) => q.status === "accepted" || q.status === "declined");
  const kpis = [
    { label: tx("kOpen"), value: money(quotes.filter((q) => q.status === "sent").reduce((sum, q) => sum + grossOf(q.lines, vatOf(q)), 0)) },
    { label: tx("kVisits"), value: String(quotes.filter((q) => q.status === "visit" && q.visitDate && q.visitDate >= today && q.visitDate <= inWeek).length) },
    { label: tx("kRate"), value: decided.length ? `${Math.round((100 * decided.filter((q) => q.status === "accepted").length) / decided.length)}%` : "—" },
  ];

  const inTab = (q: Quote, key: Tab) => (key === "all" ? q.status !== "declined" : q.status === key);
  const tabs: { key: Tab; label: string }[] = [
    { key: "all", label: tx("all") },
    ...STAGES.map((s) => ({ key: s as Tab, label: tx(`s_${s}`) })),
    { key: "declined", label: tx("s_declined") },
  ];
  const filtered = quotes.filter(
    (q) =>
      (typeFilter === "all" || q.customerType === typeFilter) &&
      inDayRange(q.createdAt, range) &&
      matchesText(query, q.number, q.customerName, q.company, q.customerEmail, q.customerPhone, q.address),
  );
  const rows = filtered.filter((q) => inTab(q, tab));
  const sel = quotes.find((q) => q.id === selId) ?? null;
  const fd = (day: string) => new Date(`${day}T12:00:00`).toLocaleDateString(loc, { weekday: "short", day: "numeric", month: "short" });

  return (
    <section data-screen-label="Quotes and site visits" style={{ display: "flex", flexDirection: "column", gap: 18 }}>
      <div style={{ display: "flex", alignItems: "flex-end", justifyContent: "space-between", gap: 16, flexWrap: "wrap" }}>
        <div style={{ maxWidth: 640 }}>
          <h1 style={{ fontSize: 30, fontWeight: 600, letterSpacing: "var(--a-ls-h1)", lineHeight: 1.2 }}>{tx("title")}</h1>
          <p style={{ color: "#737870", fontSize: 13, marginTop: 6, textWrap: "pretty" }}>{tx("sub")}</p>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
          <ExportButton dataset="quotes" filters={tab !== "all" ? { status: tab } : { open: true }} title={tab !== "all" ? `${tx("title")} · ${tx(`s_${tab}`)}` : tx("title")} fileName="quotes" />
          {mayWrite ? (
            <div ref={chooser} style={{ position: "relative" }}>
              <button
                type="button"
                className={css.red}
                disabled={creating}
                aria-haspopup="menu"
                aria-expanded={choosing}
                onClick={() => setChoosing((open) => !open)}
                style={{ ...button, padding: "0 16px", border: "1px solid #d71635", background: "#d71635", color: "#ffffff" }}
              >
                <Icon d="M12 5v14M5 12h14" size={14} width={2.4} />
                {tx("newQuote")}
              </button>
              {choosing ? (
                <div role="menu" style={{ ...card, position: "absolute", insetInlineEnd: 0, top: "calc(100% + 6px)", zIndex: 20, width: 260, padding: 6, display: "flex", flexDirection: "column", gap: 4 }}>
                  {(["private", "business"] as const).map((type) => (
                    <button
                      key={type}
                      type="button"
                      role="menuitem"
                      className={css.line}
                      onClick={() => void create(type)}
                      style={{ display: "flex", alignItems: "center", gap: 10, padding: "10px 12px", border: 0, borderRadius: 8, background: "#ffffff", textAlign: "start", width: "100%", color: "#252b28" }}
                    >
                      <span style={{ width: 32, height: 32, borderRadius: 8, background: "#f1f3f5", color: "#4a514d", display: "grid", placeItems: "center", flex: "none" }}>
                        <Icon d={type === "private" ? "M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2M12 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8z" : "M3 21h18M5 21V7l7-4 7 4v14M9 9h1M14 9h1M9 13h1M14 13h1M9 17h1M14 17h1"} size={16} width={1.9} />
                      </span>
                      <span style={{ display: "flex", flexDirection: "column", gap: 2, minWidth: 0 }}>
                        <b style={{ fontSize: 13, fontWeight: 600 }}>{tx(type === "private" ? "newPrivate" : "newBusiness")}</b>
                        <small style={{ fontSize: 11.5, color: "#737870" }}>{tx(type === "private" ? "newPrivateHint" : "newBusinessHint")}</small>
                      </span>
                    </button>
                  ))}
                </div>
              ) : null}
            </div>
          ) : null}
        </div>
      </div>

      {list.isError ? <div className="a-note is-error">{tx("loadFailed")}</div> : null}

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(180px,1fr))", gap: 12 }}>
        {kpis.map((k) => (
          <div key={k.label} style={{ ...card, padding: "16px 18px", display: "flex", flexDirection: "column", gap: 6 }}>
            <small style={{ fontSize: 11.5, color: "#737870" }}>{k.label}</small>
            <b style={{ fontSize: 24, fontWeight: 650, letterSpacing: "var(--a-ls-h2)", fontVariantNumeric: "tabular-nums" }}>
              <bdi>{list.isLoading ? "—" : k.value}</bdi>
            </b>
          </div>
        ))}
      </div>

      <FilterBar>
        <FilterSelect label={tx("fStatus")} value={tab} onChange={setTab} options={tabs.map((t) => ({ value: t.key, label: t.label, count: filtered.filter((q) => inTab(q, t.key)).length }))} />
        <FilterSelect
          label={tx("fType")}
          value={typeFilter}
          onChange={setTypeFilter}
          options={[
            { value: "all", label: tx("fTypeAll") },
            { value: "private", label: tx("t_private"), count: quotes.filter((q) => q.customerType === "private").length },
            { value: "business", label: tx("t_business"), count: quotes.filter((q) => q.customerType === "business").length },
          ]}
        />
        <SearchField value={query} onChange={setQuery} placeholder={tx("fSearch")} />
        <DateRangePicker value={range} onChange={setRange} />
      </FilterBar>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(min(100%,360px),1fr))", gap: 16, alignItems: "start" }}>
        <div style={{ ...card, padding: 8, display: "flex", flexDirection: "column", gap: 6 }}>
          {list.isLoading
            ? [0, 1, 2, 3].map((i) => <div key={i} className="a-skel" style={{ height: 70, borderRadius: 8 }} />)
            : rows.map((q) => {
                const on = q.id === selId;
                const c = ST[q.status];
                const sub = q.status === "visit" && q.visitDate ? `${tx("visitOn")} ${fd(q.visitDate)} · ${q.visitTime ?? ""}` : servicesOf(q);
                return (
                  <button
                    key={q.id}
                    type="button"
                    aria-pressed={on}
                    onClick={() => select(q.id)}
                    style={{ display: "flex", alignItems: "center", gap: 12, padding: 12, border: `1px solid ${on ? "#d71635" : "#eceee9"}`, borderRadius: 8, background: on ? "#fff6f6" : "#ffffff", textAlign: "start", width: "100%" }}
                  >
                    <span style={{ width: 36, height: 36, borderRadius: 8, background: "#f1f3f5", color: "#4a514d", display: "grid", placeItems: "center", flex: "none" }}>
                      <Icon d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8zM14 2v6h6M9 13h6M9 17h4" size={17} width={1.9} />
                    </span>
                    <span style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 2 }}>
                      <b style={{ fontSize: 13, fontWeight: 600, color: "#252b28", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{q.company || q.customerName || tx("unnamed")}</b>
                      <small style={{ fontSize: 11.5, color: "#737870", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                        <bdi>{q.number}</bdi> · {tx(`t_${q.customerType}`)} · {sub}
                      </small>
                    </span>
                    <span style={{ display: "flex", flexDirection: "column", alignItems: "flex-end", gap: 4, flex: "none" }}>
                      <b style={{ fontSize: 12.5, fontWeight: 650, color: "#252b28", fontVariantNumeric: "tabular-nums" }}>
                        <bdi>{q.lines.length ? money(grossOf(q.lines, vatOf(q))) : "—"}</bdi>
                      </b>
                      <span style={{ padding: "3px 8px", borderRadius: 999, background: c[0], color: c[1], fontSize: 10.5, fontWeight: 650, whiteSpace: "nowrap" }}>{tx(`s_${q.status}`)}</span>
                    </span>
                  </button>
                );
              })}
          {!list.isLoading && rows.length === 0 ? <p style={{ padding: "30px 12px", textAlign: "center", color: "#737870", fontSize: 13 }}>{tx(quotes.length > 0 ? "fNone" : "none")}</p> : null}
        </div>

        <div style={{ ...card, padding: "18px 20px", display: "flex", flexDirection: "column", gap: 18 }}>
          {!sel ? (
            <p style={{ padding: "40px 10px", textAlign: "center", color: "#737870", fontSize: 13 }}>{tx("select")}</p>
          ) : (
            <Detail
              key={sel.id}
              quote={sel}
              mayWrite={mayWrite}
              teams={(teams.data?.teams ?? []).filter((t) => t.isActive !== false).map((t) => t.name)}
              bookingSetup={bookingSetup}
              serviceName={serviceName}
              onChange={setQuote}
              onDeleted={() => {
                queryClient.setQueryData<{ quotes: Quote[] }>(["admin", "sales-quotes"], (current) =>
                  current ? { quotes: current.quotes.filter((row) => row.id !== sel.id) } : current,
                );
                select(null);
              }}
            />
          )}
        </div>
      </div>
    </section>
  );
}

/** What the inputs hold while they are being typed in; saved on leaving the field. */
interface Draft {
  customerFirstName: string;
  customerLastName: string;
  company: string;
  customerEmail: string;
  customerPhone: string;
  address: string;
  needs: string;
  visitNote: string;
  visitBy: string;
  visitDate: string;
  visitTime: string;
  validUntil: string;
}

type LineDraft = { description: string; price: string };

const draftOf = (q: Quote): Draft => ({
  customerFirstName: q.customerFirstName ?? splitName(q.customerName).first,
  customerLastName: q.customerLastName ?? splitName(q.customerName).last,
  company: q.company ?? "",
  customerEmail: q.customerEmail ?? "",
  customerPhone: q.customerPhone ?? "",
  address: q.address ?? "",
  needs: q.needs ?? "",
  visitNote: q.visitNote ?? "",
  visitBy: q.visitBy ?? "",
  visitDate: q.visitDate ?? "",
  visitTime: q.visitTime ?? "10:00",
  validUntil: q.validUntil ?? "",
});

const linesOf = (q: Quote): LineDraft[] => q.lines.map((l) => ({ description: l.description, price: String(r2(l.qty * l.unitNet)) }));
const parseLines = (lines: LineDraft[]): Line[] => lines.map((l) => ({ description: l.description.trim(), qty: 1, unitNet: parseNum(l.price) }));

function Detail({
  quote,
  mayWrite,
  teams,
  bookingSetup,
  serviceName,
  onChange,
  onDeleted,
}: {
  quote: Quote;
  mayWrite: boolean;
  teams: string[];
  bookingSetup: BookingSetup;
  serviceName: (key: string | null) => string;
  onChange: (quote: Quote) => void;
  onDeleted: () => void;
}) {
  const { sdk } = useApi();
  const documentExport = useDocumentExport();
  const { locale } = useI18n();
  const tx = useText(TEXT);
  const toast = useToast();
  const router = useRouter();
  const loc = dateTag(locale);
  const rtl = LOCALE_META[locale].dir === "rtl";

  const [draft, setDraft] = useState<Draft>(() => draftOf(quote));
  const [lines, setLines] = useState<LineDraft[]>(() => linesOf(quote));
  const [otherWho, setOtherWho] = useState(false);
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  // Saves run one after another, and an action waits for the last one, so a
  // click on "Send" right after typing an email sends with that email.
  const chain = useRef<Promise<unknown>>(Promise.resolve());

  const vat = vatOf(quote);
  const parsed = parseLines(lines);
  const net = r2(netOf(parsed));
  const gross = grossOf(parsed, vat);

  const save = (body: Record<string, unknown>) => {
    const next = chain.current.then(async () => {
      try {
        const { quote: fresh } = await sdk.http.patch<{ quote: Quote }>(`/api/sales-quotes/${quote.id}`, body);
        onChange(fresh);
      } catch {
        toast(tx("failed"));
      }
    });
    chain.current = next;
    return next;
  };

  const saveText = (key: keyof Draft) => {
    const value = draft[key].trim();
    if (key === "customerFirstName" || key === "customerLastName") {
      // The two halves travel together; the API makes the whole name from them.
      const first = draft.customerFirstName.trim();
      const last = draft.customerLastName.trim();
      const before = draftOf(quote);
      if (first !== before.customerFirstName || last !== before.customerLastName) void save({ customerFirstName: first, customerLastName: last });
      return;
    }
    const current = quote[key] ?? "";
    if (value !== current) void save({ [key]: value });
  };

  const saveLines = (next: LineDraft[]) => {
    // Compared as tuples: jsonb hands the lines back with their keys reordered.
    const key = (list: Line[]) => JSON.stringify(list.map((l) => [l.description, l.qty, l.unitNet]));
    if (key(parseLines(next)) !== key(quote.lines)) void save({ lines: parseLines(next) });
  };

  /** Runs a step after any pending save, then shows the result. */
  const act = async (path: string, done: (fresh: Quote, order?: { id: string; reference: string }) => string, body?: unknown) => {
    setBusy(true);
    try {
      await chain.current;
      const result = await sdk.http.post<{ quote: Quote; order?: { id: string; reference: string } }>(`/api/sales-quotes/${quote.id}/${path}`, body ?? {});
      onChange(result.quote);
      toast(done(result.quote, result.order));
    } catch (error) {
      const message = error instanceof ApiError ? error.message : "";
      toast(
        /email first/i.test(message)
          ? tx("needEmail")
          : /at least one line/i.test(message)
            ? tx("needLines")
            : /date for the visit/i.test(message)
              ? tx("needDate")
              : error instanceof ApiError && error.status >= 500 && path === "send"
                ? tx("mailFailed")
                : tx("failed"),
      );
    } finally {
      setBusy(false);
    }
  };

  const onSend = () => {
    if (parsed.length === 0) return toast(tx("needLines"));
    if (!draft.customerEmail.trim()) return toast(tx("needEmail"));
    void act("send", (fresh) => tx("sentT", { email: fresh.customerEmail ?? "" }));
  };
  const onDelete = async () => {
    if (!window.confirm(tx("removeQ"))) return;
    try {
      await chain.current;
      await sdk.http.delete(`/api/sales-quotes/${quote.id}`);
      onDeleted();
      toast(tx("deletedT"));
    } catch {
      toast(tx("failed"));
    }
  };

  const onPrint = async () => {
    // Opened inside the click, before anything is awaited, or the browser
    // treats it as an unrequested pop-up.
    const w = window.open("", "_blank");
    if (!w) return toast(tx("popup"));
    try {
      await chain.current;
      if (!(await documentExport.authorize("quote", quote.id))) {
        w.close();
        toast(documentExport.text("pending"));
        return;
      }
      const { company } = await sdk.http.get<{ company: Company }>("/api/sales-quotes/company");
      // A blob page rather than document.write into the blank window: it is a
      // real document of its own, so the logo loads before the print dialog.
      const url = URL.createObjectURL(new Blob([angebotHtml({ ...quote, lines: parsed }, company)], { type: "text/html" }));
      w.location.href = url;
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch {
      w.close();
      toast(tx("failed"));
    }
  };

  const si = STAGES.indexOf(quote.status);
  const c = ST[quote.status];
  const canEdit = mayWrite;
  const whoOptions = [...teams];
  if (draft.visitBy && !whoOptions.includes(draft.visitBy)) whoOptions.push(draft.visitBy);
  const plan = useMemo(() => bookingPlan(quote.booking, quote.service), [quote.booking, quote.service]);

  const business = quote.customerType === "business";

  const text = (key: keyof Draft, label: string, extra?: { type?: string }) => (
    <label style={fieldLabel}>
      {label}
      <input
        dir="auto"
        type={extra?.type ?? "text"}
        value={draft[key]}
        readOnly={!canEdit}
        onChange={(event) => setDraft((d) => ({ ...d, [key]: event.target.value }))}
        onBlur={() => saveText(key)}
        style={input}
      />
    </label>
  );

  return (
    <>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 10, flexWrap: "wrap" }}>
        <div style={{ display: "flex", flexDirection: "column", gap: 3 }}>
          <b style={{ fontSize: 17, fontWeight: 650, fontVariantNumeric: "tabular-nums" }}>
            <bdi>{quote.number}</bdi>
          </b>
          <small style={{ fontSize: 11.5, color: "#737870" }}>
            {new Date(quote.createdAt).toLocaleDateString(loc, { day: "numeric", month: "short", year: "numeric" })} ·{" "}
            {canEdit && quote.source !== "website" ? (
              <select className={css.src} value={quote.source} aria-label={tx("src_team")} onChange={(event) => void save({ source: event.target.value })}>
                <option value="phone">{tx("src_phone")}</option>
                <option value="team">{tx("src_team")}</option>
              </select>
            ) : (
              tx(`src_${quote.source}`)
            )}{" "}
            ·{" "}
            {canEdit ? (
              <select className={css.src} value={quote.customerType} aria-label={tx("typeLabel")} onChange={(event) => void save({ customerType: event.target.value === "business" ? "business" : "private" })}>
                <option value="private">{tx("t_private")}</option>
                <option value="business">{tx("t_business")}</option>
              </select>
            ) : (
              tx(`t_${quote.customerType}`)
            )}
          </small>
        </div>
        <span style={{ padding: "4px 10px", borderRadius: 999, background: c[0], color: c[1], fontSize: 11, fontWeight: 650 }}>{tx(`s_${quote.status}`)}</span>
      </div>

      {quote.status !== "declined" ? (
        <div style={{ display: "flex", alignItems: "flex-start" }}>
          {STAGES.map((stage, i) => {
            const done = i <= si;
            return (
              <div key={stage} style={{ flex: 1, display: "flex", flexDirection: "column", gap: 6, minWidth: 0 }}>
                <div style={{ display: "flex", alignItems: "center" }}>
                  <span style={{ width: 24, height: 24, borderRadius: "50%", border: `1.5px solid ${done ? "#d71635" : "#cfd3cb"}`, background: done ? "#d71635" : "#ffffff", color: done ? "#ffffff" : "#92958e", display: "grid", placeItems: "center", fontSize: 11, fontWeight: 700, flex: "none" }}>{i + 1}</span>
                  {i < STAGES.length - 1 ? <span style={{ flex: 1, height: 2, margin: "0 6px", borderRadius: 2, background: i < si ? "#d71635" : "#e3e5de" }} /> : null}
                </div>
                <small style={{ fontSize: 11, fontWeight: 600, color: done ? "#252b28" : "#92958e", paddingInlineEnd: 6 }}>{tx(`s_${stage}`)}</small>
              </div>
            );
          })}
        </div>
      ) : null}

      {quote.leadId ? (
        <button type="button" onClick={() => router.push(`/${locale}${ADMIN_PATHS.inbox}?id=${quote.leadId}`)} style={{ alignSelf: "flex-start", padding: 0, border: 0, background: "transparent", color: "#d71635", fontSize: 12, fontWeight: 600 }}>
          {tx("fromLead")} {rtl ? "‹" : "›"}
        </button>
      ) : null}

      <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        <b style={{ fontSize: 13, fontWeight: 650 }}>{business ? tx("companySection") : tx("customer")}</b>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(min(100%,180px),1fr))", gap: 10 }}>
          {business ? text("company", tx("companyName")) : null}
          {text("customerFirstName", business ? `${tx("contact")} · ${tx("firstName")}` : tx("firstName"))}
          {text("customerLastName", business ? `${tx("contact")} · ${tx("lastName")}` : tx("lastName"))}
          {text("customerEmail", tx("email"), { type: "email" })}
          {text("customerPhone", tx("phone"), { type: "tel" })}
          {text("address", tx("addr"))}
        </div>
        <label style={fieldLabel}>
          {tx("needs")}
          <textarea
            dir="auto"
            rows={2}
            value={draft.needs}
            readOnly={!canEdit}
            onChange={(event) => setDraft((d) => ({ ...d, needs: event.target.value }))}
            onBlur={() => saveText("needs")}
            style={{ padding: "10px 12px", border: "1px solid #cfd3cb", borderRadius: 6, background: "#ffffff", fontSize: 13, color: "#252b28", resize: "vertical", fontFamily: "inherit" }}
          />
        </label>
      </div>

      {divider}

      <BookingServices plan={plan} serviceName={serviceName} canEdit={canEdit} onOpen={() => setEditing(true)} />
      {editing ? (
        <BookingEditor
          initial={plan}
          setup={bookingSetup}
          number={quote.number}
          canEdit={canEdit}
          onSave={(next) => save({ booking: next, service: mainService(next) })}
          onClose={() => setEditing(false)}
        />
      ) : null}

      {divider}

      <QuoteFiles quote={quote} canEdit={canEdit} onChange={onChange} />

      {divider}

      <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        <b style={{ fontSize: 13, fontWeight: 650 }}>{tx("visit")}</b>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(min(100%,140px),1fr))", gap: 10 }}>
          <label style={fieldLabel}>
            {tx("vDate")}
            <input dir="auto" type="date" value={draft.visitDate} disabled={!canEdit} onChange={(event) => setDraft((d) => ({ ...d, visitDate: event.target.value }))} onBlur={() => saveText("visitDate")} style={input} />
          </label>
          <label style={fieldLabel}>
            {tx("vTime")}
            <input dir="auto" type="time" value={draft.visitTime} disabled={!canEdit} onChange={(event) => setDraft((d) => ({ ...d, visitTime: event.target.value }))} onBlur={() => draft.visitTime && saveText("visitTime")} style={input} />
          </label>
          <label style={fieldLabel}>
            {tx("vWho")}
            {otherWho ? (
              <input
                dir="auto"
                autoFocus
                value={draft.visitBy}
                onChange={(event) => setDraft((d) => ({ ...d, visitBy: event.target.value }))}
                onBlur={() => {
                  saveText("visitBy");
                  setOtherWho(false);
                }}
                style={input}
              />
            ) : (
              <select
                value={draft.visitBy}
                disabled={!canEdit}
                onChange={(event) => {
                  if (event.target.value === OTHER) {
                    setDraft((d) => ({ ...d, visitBy: "" }));
                    setOtherWho(true);
                    return;
                  }
                  setDraft((d) => ({ ...d, visitBy: event.target.value }));
                  void save({ visitBy: event.target.value });
                }}
                style={selectStyle}
              >
                <option value="">{tx("unassigned")}</option>
                {whoOptions.map((name) => (
                  <option key={name} value={name}>
                    {name}
                  </option>
                ))}
                <option value={OTHER}>{tx("vOther")}</option>
              </select>
            )}
          </label>
        </div>
        <label style={fieldLabel}>
          {tx("vNote")}
          <input dir="auto" value={draft.visitNote} readOnly={!canEdit} onChange={(event) => setDraft((d) => ({ ...d, visitNote: event.target.value }))} onBlur={() => saveText("visitNote")} style={input} />
        </label>
      </div>

      {divider}

      <div className={css.lines} style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10 }}>
          <b style={{ fontSize: 13, fontWeight: 650 }}>{tx("lines")}</b>
          {canEdit ? (
            <button
              type="button"
              className={css.line}
              onClick={() => {
                const next = [...lines, { description: "", price: "0" }];
                setLines(next);
                saveLines(next);
              }}
              style={{ ...button, gap: 6, minHeight: 32, padding: "0 10px" }}
            >
              <Icon d="M12 5v14M5 12h14" size={12} width={2.6} />
              {tx("addLine")}
            </button>
          ) : null}
        </div>
        {lines.length === 0 ? (
          <p style={{ padding: 16, border: "1px dashed #cfd3cb", borderRadius: 8, textAlign: "center", color: "#737870", fontSize: 12.5 }}>{tx("noLines")}</p>
        ) : (
          <>
            <div className={css.lineRow} style={{ fontSize: 11, color: "#92958e", padding: "0 2px" }}>
              <span>{tx("lD")}</span>
              <span>{tx("lP")}</span>
              <span />
            </div>
            {lines.map((line, i) => {
              const set = (key: keyof LineDraft, value: string) => setLines((current) => current.map((l, j) => (j === i ? { ...l, [key]: value } : l)));
              const cell: CSSProperties = { height: 36, padding: "0 8px", border: "1px solid #cfd3cb", borderRadius: 6, background: "#ffffff", fontSize: 12.5, color: "#252b28", minWidth: 0, fontVariantNumeric: "tabular-nums" };
              return (
                <div key={i} className={css.lineRow}>
                  <input dir="auto" value={line.description} readOnly={!canEdit} onChange={(event) => set("description", event.target.value)} onBlur={() => saveLines(lines)} style={{ ...cell, padding: "0 10px" }} />
                  <input dir="auto" inputMode="decimal" aria-label={tx("lP")} value={line.price} readOnly={!canEdit} onChange={(event) => set("price", event.target.value)} onBlur={() => saveLines(lines)} style={cell} />
                  {canEdit ? (
                    <button
                      type="button"
                      className={css.del}
                      aria-label={tx("removeLine")}
                      onClick={() => {
                        const next = lines.filter((_, j) => j !== i);
                        setLines(next);
                        saveLines(next);
                      }}
                      style={{ width: 28, height: 28, display: "grid", placeItems: "center", border: 0, borderRadius: 6, background: "transparent", color: "#92958e", padding: 0 }}
                    >
                      <Icon d="M6 6l12 12M18 6L6 18" size={14} width={2.2} />
                    </button>
                  ) : (
                    <span />
                  )}
                </div>
              );
            })}
            <div style={{ display: "flex", flexDirection: "column", gap: 6, marginTop: 4, paddingTop: 10, borderTop: "1px solid #eceee9", fontSize: 12.5 }}>
              <Sum label={tx("net")} value={money(net)} />
              <Sum label={tx("vat", { n: String(vat) })} value={money(gross - net)} />
              <Sum label={tx("gross")} value={money(gross)} strong />
            </div>
          </>
        )}
        <label style={{ ...fieldLabel, maxWidth: 200 }}>
          {tx("valid")}
          <input dir="auto" type="date" value={draft.validUntil} disabled={!canEdit} onChange={(event) => setDraft((d) => ({ ...d, validUntil: event.target.value }))} onBlur={() => saveText("validUntil")} style={input} />
        </label>
      </div>

      {divider}

      {quote.sentAt ? (
        <small style={{ fontSize: 11.5, color: "#737870" }}>
          {tx("sentOn")} {new Date(quote.sentAt).toLocaleDateString(loc, { day: "numeric", month: "short", year: "numeric" })}
          {quote.customerEmail ? (
            <>
              {" · "}
              <bdi>{quote.customerEmail}</bdi>
            </>
          ) : null}
        </small>
      ) : null}

      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
        {canEdit && ["request", "visit", "sent"].includes(quote.status) ? (
          <button type="button" className={css.red} disabled={busy} onClick={onSend} style={{ ...button, padding: "0 16px", border: "1px solid #d71635", background: "#d71635", color: "#ffffff" }}>
            <Icon d="M22 2L11 13M22 2l-7 20-4-9-9-4z" size={15} width={2} />
            {quote.status === "sent" ? tx("resend") : tx("send")}
          </button>
        ) : null}
        {canEdit && quote.status === "sent" ? (
          <>
            <button
              type="button"
              disabled={busy}
              onClick={() => void act("accept", (fresh, order) => tx("orderT", { r: order?.reference ?? fresh.order?.reference ?? "" }))}
              style={{ ...button, border: "1px solid #3f705a", background: "#edf5ed", color: "#2f5a47" }}
            >
              {tx("accept")}
            </button>
            <button type="button" disabled={busy} onClick={() => void act("decline", () => tx("declinedT"))} style={{ ...button, color: "#4a514d" }}>
              {tx("decline")}
            </button>
          </>
        ) : null}
        {canEdit && (quote.status === "accepted" || quote.status === "declined") ? (
          <button type="button" disabled={busy} onClick={() => void act("reopen", () => tx("reopenedT"))} style={button}>
            {tx("reopen")}
          </button>
        ) : null}
        {quote.order ? (
          <button type="button" onClick={() => router.push(`/${locale}${ADMIN_PATHS.orders}/${quote.order!.id}`)} style={{ ...button, border: "1px solid #3f705a", background: "#edf5ed", color: "#2f5a47" }}>
            <Icon d="M1 6h13v10H1zM14 9h4l3 3v4h-7M5.5 19a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM17.5 19a2 2 0 1 0 0-4 2 2 0 0 0 0 4z" size={15} width={2} />
            {tx("openOrder")} · <bdi>{quote.order.reference}</bdi>
          </button>
        ) : null}
        <button type="button" className={css.line} onClick={() => void onPrint()} style={button}>
          <Icon d="M6 9V3h12v6M6 18H4v-7h16v7h-2M7 14h10v7H7z" size={15} width={2} />
          {tx("print")}
        </button>
        <span style={{ flex: 1 }} />
        {canEdit ? (
          <button type="button" onClick={() => void onDelete()} style={{ minHeight: 36, padding: "0 4px", border: 0, background: "transparent", color: "#b7122b", fontSize: 12, fontWeight: 600 }}>
            {tx("remove")}
          </button>
        ) : null}
      </div>
    </>
  );
}

const sizeOf = (bytes: number) => (bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`);

function QuoteFiles({ quote, canEdit, onChange }: { quote: Quote; canEdit: boolean; onChange: (quote: Quote) => void }) {
  const { sdk } = useApi();
  const tx = useText(TEXT);
  const toast = useToast();
  const [busyKind, setBusyKind] = useState<FileKind | null>(null);
  const inputs = useRef<Record<FileKind, HTMLInputElement | null>>({ company: null, attachment: null });

  const upload = async (kind: FileKind, file: File) => {
    if (file.type !== "application/pdf" && !/\.pdf$/i.test(file.name)) return toast(tx("onlyPdf"));
    if (file.size > FILE_MAX_BYTES) return toast(tx("tooBig"));
    setBusyKind(kind);
    try {
      const form = new FormData();
      form.append("file", file);
      const { quote: fresh } = await sdk.http.post<{ quote: Quote }>(`/api/sales-quotes/${quote.id}/files`, form, { query: { kind }, timeoutMs: 120_000 });
      onChange(fresh);
    } catch (error) {
      toast(error instanceof ApiError && error.status === 413 ? tx("tooBig") : error instanceof ApiError && error.status === 422 ? tx("onlyPdf") : tx("failed"));
    } finally {
      setBusyKind(null);
    }
  };

  const open = async (file: QuoteFile) => {
    const w = window.open("", "_blank");
    if (!w) return toast(tx("popup"));
    try {
      const path = `/api/sales-quotes/${quote.id}/files/${file.id}`;
      const get = (token: string) => fetch(`${API_URL}${path}`, { headers: token ? { Authorization: `Bearer ${token}` } : {}, credentials: "include" });
      let response = await get(sdk.http.getAccessToken());
      if (response.status === 401) {
        const renewed = await sdk.http.renewAccessToken();
        if (renewed) response = await get(renewed);
      }
      if (!response.ok) throw new Error(String(response.status));
      const url = URL.createObjectURL(new Blob([await response.arrayBuffer()], { type: "application/pdf" }));
      w.location.href = url;
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch {
      w.close();
      toast(tx("failed"));
    }
  };

  const remove = async (file: QuoteFile) => {
    if (!window.confirm(tx("removeFileQ"))) return;
    try {
      const { quote: fresh } = await sdk.http.delete<{ quote: Quote }>(`/api/sales-quotes/${quote.id}/files/${file.id}`);
      onChange(fresh);
    } catch {
      toast(tx("failed"));
    }
  };

  const group = (kind: FileKind, label: string) => {
    const files = quote.files.filter((file) => file.kind === kind);
    return (
      <div key={kind} style={{ display: "flex", flexDirection: "column", gap: 6 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
          <span style={{ fontSize: 11.5, color: "#737870" }}>{label}</span>
          {canEdit ? (
            <>
              <input
                ref={(element) => {
                  inputs.current[kind] = element;
                }}
                type="file"
                accept="application/pdf,.pdf"
                hidden
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  event.target.value = "";
                  if (file) void upload(kind, file);
                }}
              />
              <button type="button" className={css.line} disabled={busyKind !== null} onClick={() => inputs.current[kind]?.click()} style={{ ...button, gap: 6, minHeight: 32, padding: "0 10px" }}>
                <Icon d="M12 16V4M7 9l5-5 5 5M4 20h16" size={13} width={2.2} />
                {busyKind === kind ? tx("uploading") : kind === "company" && files.length ? tx("replace") : tx("upload")}
              </button>
            </>
          ) : null}
        </div>
        {files.length === 0 ? (
          <p style={{ padding: 12, border: "1px dashed #cfd3cb", borderRadius: 8, textAlign: "center", color: "#92958e", fontSize: 12 }}>{tx("noFile")}</p>
        ) : (
          files.map((file) => (
            <div key={file.id} style={{ display: "flex", alignItems: "center", gap: 10, padding: "8px 10px", border: "1px solid #eceee9", borderRadius: 8 }}>
              <span style={{ color: "#d71635", display: "grid", flex: "none" }}>
                <Icon d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8zM14 2v6h6" size={16} width={1.9} />
              </span>
              <button
                type="button"
                title={tx("openFile")}
                onClick={() => void open(file)}
                style={{ flex: 1, minWidth: 0, padding: 0, border: 0, background: "transparent", textAlign: "start", color: "#252b28", fontSize: 12.5, fontWeight: 600, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}
              >
                <bdi>{file.name}</bdi>
              </button>
              <small style={{ color: "#92958e", fontSize: 11, flex: "none" }}>
                <bdi>{sizeOf(file.bytes)}</bdi>
              </small>
              {canEdit ? (
                <button
                  type="button"
                  className={css.del}
                  aria-label={tx("removeFile")}
                  onClick={() => void remove(file)}
                  style={{ width: 28, height: 28, display: "grid", placeItems: "center", border: 0, borderRadius: 6, background: "transparent", color: "#92958e", padding: 0, flex: "none" }}
                >
                  <Icon d="M6 6l12 12M18 6L6 18" size={14} width={2.2} />
                </button>
              ) : null}
            </div>
          ))
        )}
      </div>
    );
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <b style={{ fontSize: 13, fontWeight: 650 }}>{tx("files")}</b>
      {quote.customerType === "business" ? group("company", tx("companyFile")) : null}
      {group("attachment", tx("attachments"))}
    </div>
  );
}

function Sum({ label, value, strong }: { label: ReactNode; value: string; strong?: boolean }) {
  return (
    <div style={{ display: "flex", justifyContent: "space-between", gap: 10, ...(strong ? { fontSize: 15, fontWeight: 700, color: "#252b28" } : { color: "#4a514d" }) }}>
      <span>{label}</span>
      <span style={{ fontVariantNumeric: "tabular-nums" }}>
        <bdi>{value}</bdi>
      </span>
    </div>
  );
}

function Icon({ d, size, width }: { d: string; size: number; width: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={width} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={d} />
    </svg>
  );
}

// ── The printed Angebot ───────────────────────────────────────────────────

const esc = (value: unknown) =>
  String(value ?? "").replace(/[&<>"]/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[ch]!);
const deDate = (value: string | number | Date) => new Date(typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) ? `${value}T12:00:00` : value).toLocaleDateString("de-DE");
const rate = (value: number) => String(value).replace(".", ",");

/**
 * The German Angebot, as the prototype prints it: logo and title, the
 * customer's address beside the number, date and validity, the priced table
 * with net, VAT and total, and a footer with the company's details from the
 * settings — every line the settings leave empty is simply left out.
 */
function angebotHtml(q: Quote, co: Company): string {
  const vat = vatOf(q);
  const net = r2(netOf(q.lines));
  const gross = grossOf(q.lines, vat);
  // The same checked logo the dashboard shows; a path that no longer ships falls back.
  const logo = new URL(logoSrc(co.logo), window.location.origin).href;
  const name = [co.name, co.legalForm && !co.name.includes(co.legalForm) ? co.legalForm : ""].filter(Boolean).join(" ");
  const rows = q.lines
    .map((l) => `<tr><td>${esc(l.description || "—")}</td><td class="r">${euroDe(l.qty * l.unitNet)}</td></tr>`)
    .join("");
  const foot = [
    [`<b>${esc(name)}</b>`, esc(co.address), co.managingDirector ? `Geschäftsführung: ${esc(co.managingDirector)}` : ""],
    [esc(co.email), esc(co.phone), esc(co.website)],
    [
      co.register ? esc(co.register) : "",
      co.vatId ? `USt-IdNr.: ${esc(co.vatId)}` : "",
      co.taxNumber ? `St.-Nr.: ${esc(co.taxNumber)}` : "",
      co.iban ? `IBAN: ${esc(co.iban)}${co.bic ? ` · BIC: ${esc(co.bic)}` : ""}` : "",
      co.bank ? esc(co.bank) : "",
    ],
  ]
    .map((col) => `<div>${col.filter(Boolean).join("<br>")}</div>`)
    .join("");
  const script = "scr" + "ipt";

  return `<!DOCTYPE html><html lang="de"><head><meta charset="utf-8"><title>Angebot ${esc(q.number)}</title><style>
body{font-family:Helvetica,Arial,sans-serif;color:#252b28;margin:48px;font-size:12.5px;line-height:1.5}
header{display:flex;justify-content:space-between;align-items:flex-start;border-bottom:2px solid #d71635;padding-bottom:18px;margin-bottom:26px}
header img{height:34px}h1{font-size:24px;margin:0 0 4px}small{color:#737870}p{margin:0 0 6px}
.grid{display:grid;grid-template-columns:1.2fr 1fr;gap:28px;margin-bottom:22px}
.meta td{padding:2px 0;border:0}.meta td:first-child{color:#737870;padding-right:18px}
table{width:100%;border-collapse:collapse}td{padding:9px 0;border-bottom:1px solid #e3e5de;vertical-align:top}td+td{padding-left:14px}
.r{text-align:right;white-space:nowrap}.h td{color:#737870;font-size:11px}.t td{border-bottom:0;font-weight:700;font-size:15px;padding-top:12px}
footer{margin-top:40px;padding-top:14px;border-top:1px solid #e3e5de;display:grid;grid-template-columns:repeat(3,1fr);gap:18px;font-size:10.5px;color:#4a514d}
@media print{body{margin:18mm 16mm}}
</style></head><body>
<header>${logo ? `<img src="${esc(logo)}" alt="${esc(co.name)}">` : `<b style="font-size:20px;color:#d71635">${esc(co.name)}</b>`}<div style="text-align:right"><h1>Angebot</h1><small>${esc(q.number)}</small></div></header>
<div class="grid"><div><small>${esc(name)}${co.address ? ` · ${esc(co.address)}` : ""}</small><p style="margin-top:8px"><b>${esc(q.company || q.customerName)}</b>${q.company && q.customerName ? `<br>${esc(q.customerName)}` : ""}${q.address ? `<br>${esc(q.address)}` : ""}</p></div>
<table class="meta"><tr><td>Angebotsnr.</td><td>${esc(q.number)}</td></tr><tr><td>Datum</td><td>${deDate(q.sentAt ?? Date.now())}</td></tr>${q.validUntil ? `<tr><td>Gültig bis</td><td><b>${deDate(q.validUntil)}</b></td></tr>` : ""}</table></div>
<table><tr class="h"><td>Leistung</td><td class="r">Preis (netto)</td></tr>${rows}
<tr><td>Nettobetrag</td><td class="r">${euroDe(net)}</td></tr>
<tr><td>zzgl. ${esc(rate(vat))} % USt.</td><td class="r">${euroDe(gross - net)}</td></tr>
<tr class="t"><td>Angebotssumme</td><td class="r">${euroDe(gross)}</td></tr></table>
<p style="margin-top:22px">Wir freuen uns auf Ihren Auftrag. Bitte bestätigen Sie das Angebot per E-Mail oder telefonisch.</p>
<footer>${foot}</footer>
<${script}>window.onload=function(){setTimeout(function(){window.print()},350)}</${script}>
</body></html>`;
}
