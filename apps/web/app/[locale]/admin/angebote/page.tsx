"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";

import { AdminShell, useToast } from "@/app/components/admin/AdminShell";
import { DateRangePicker, inDayRange, type DayRange } from "@/app/components/admin/DateRange";
import { ExportButton } from "@/app/components/admin/ExportButton";
import { FilterBar, FilterSelect, SearchField, matchesText } from "@/app/components/admin/FilterSelect";
import { PhotoGrid } from "@/app/components/admin/office-files";
import { SERVICE_TEXT, dateTag, dayKey, euroDe, money } from "@/lib/admin/format";
import { ADMIN_PATHS } from "@/lib/admin/nav";
import { defineText, useText } from "@/lib/admin/text";
import { useDocumentExport } from "@/lib/admin/document-export";
import { ApiError, useApi } from "@/lib/api";
import { LOCALE_META } from "@/lib/i18n/config";
import { useI18n } from "@/lib/i18n/provider";
import { logoSrc } from "@/lib/site/defaults";

import type { Plan } from "@/lib/booking/plan";

import { BookingEditor, BookingServices, bookingPlan, chosenServices, mainService, useBookingSetup, type BookingSetup } from "./BookingDetails";
import { QuoteAddresses, primaryAddress } from "./QuoteAddresses";
import { QuotePrices } from "./QuotePrices";
import {
  ICONS,
  Icon,
  Section,
  Sum,
  button,
  card,
  fieldLabel,
  grossOf,
  input,
  linesOf,
  netOf,
  parseLines,
  r2,
  selectStyle,
  textArea,
  vatOf,
  type Company,
  type CustomerType,
  type FileKind,
  type Line,
  type LineDraft,
  type Quote,
  type QuoteFile,
  type Status,
} from "./quote-shared";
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
  jobDate: { de: "Ausführungstermin", en: "Job date", ar: "موعد التنفيذ", tr: "İş tarihi" },
  jobDateHint: {
    de: "Optional. Ohne Termin wird der Auftrag in der Auftragsliste rot markiert, bis du ihn einträgst.",
    en: "Optional. Without a date the booking is marked red on the orders list until you set one.",
    ar: "اختياري. بدون موعد يُعلَّم الطلب بالأحمر في قائمة الطلبات حتى تحدّد موعده.",
    tr: "İsteğe bağlı. Tarih olmadan sipariş, siz girene kadar sipariş listesinde kırmızı işaretlenir.",
  },
  jobDateBad: { de: "Dieser Tag ist nicht buchbar (vergangen, Sonntag, Feiertag oder geschlossen).", en: "That day cannot be booked (past, Sunday, holiday or closed).", ar: "لا يمكن الحجز في هذا اليوم (ماضٍ أو أحد أو عطلة أو مغلق).", tr: "Bu gün rezerve edilemez (geçmiş, pazar, tatil veya kapalı)." },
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
  customerPhotos: { de: "Fotos vom Kunden", en: "Photos from the customer", ar: "صور من الزبون", tr: "Müşterinin fotoğrafları" },
  attachments: { de: "Anhänge zum Angebot (PDF oder Excel)", en: "Quote attachments (PDF or Excel)", ar: "مرفقات العرض (PDF أو Excel)", tr: "Teklif ekleri (PDF veya Excel)" },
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
  back: { de: "Alle Angebote", en: "All quotes", ar: "كل العروض", tr: "Tüm teklifler" },
  createdOn: { de: "Angelegt am", en: "Created", ar: "أُنشئ في", tr: "Oluşturuldu" },
  secAddresses: { de: "Adressen", en: "Addresses", ar: "العناوين", tr: "Adresler" },
  secServices: { de: "Leistungen & Buchungsdetails", en: "Services & booking details", ar: "الخدمات وتفاصيل الحجز", tr: "Hizmetler ve rezervasyon detayları" },
  secPrices: { de: "Preise nach Leistung", en: "Prices by service", ar: "الأسعار حسب الخدمة", tr: "Hizmete göre fiyatlar" },
  summary: { de: "Übersicht", en: "Summary", ar: "الملخص", tr: "Özet" },
  actions: { de: "Aktionen", en: "Actions", ar: "الإجراءات", tr: "İşlemler" },
  jump: { de: "Abschnitte", en: "Sections", ar: "الأقسام", tr: "Bölümler" },
  colNumber: { de: "Nummer", en: "Number", ar: "الرقم", tr: "Numara" },
  colCustomer: { de: "Kunde", en: "Customer", ar: "الزبون", tr: "Müşteri" },
  colServices: { de: "Leistungen", en: "Services", ar: "الخدمات", tr: "Hizmetler" },
  colVisit: { de: "Besichtigung", en: "Site visit", ar: "المعاينة", tr: "Keşif" },
  colTotal: { de: "Summe", en: "Total", ar: "المجموع", tr: "Toplam" },
  colStatus: { de: "Status", en: "Status", ar: "الحالة", tr: "Durum" },
  noService: { de: "Keine Leistung gewählt", en: "No service chosen", ar: "لم تُختر خدمة", tr: "Hizmet seçilmedi" },
  noAddress: { de: "Noch keine Adresse", en: "No address yet", ar: "لا يوجد عنوان بعد", tr: "Henüz adres yok" },
  uploadAny: { de: "PDF oder Excel hochladen", en: "Upload PDF or Excel", ar: "رفع ملف PDF أو Excel", tr: "PDF veya Excel yükle" },
  onlyPdfExcel: { de: "Nur PDF- und Excel-Dateien (xlsx, xls, csv) sind möglich.", en: "Only PDF and Excel files (xlsx, xls, csv) can be added.", ar: "يمكن رفع ملفات PDF وExcel فقط (xlsx أو xls أو csv).", tr: "Yalnızca PDF ve Excel dosyaları (xlsx, xls, csv) eklenebilir." },
  download: { de: "Herunterladen", en: "Download", ar: "تنزيل", tr: "İndir" },
});

const STAGES: Status[] = ["request", "visit", "sent", "accepted"];

const ST: Record<Status, [string, string]> = {
  request: ["#fbf4e4", "#5c4a00"],
  visit: ["#eef2fb", "#3d5a99"],
  sent: ["#fff6f6", "#b7122b"],
  accepted: ["#edf5ed", "#3f705a"],
  declined: ["#f5f5f0", "#4a514d"],
};

const OTHER = "__other__";

const BUILTIN_SERVICES = ["moving", "cleaning", "renovation", "disposal"] as const;
const GERMAN_SERVICE: Record<(typeof BUILTIN_SERVICES)[number], string> = { moving: "Umzug", cleaning: "Reinigung", renovation: "Renovierung", disposal: "Entrümpelung" };

const FILE_MAX_BYTES = 10 * 1024 * 1024;
const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000";

export default function QuotesPage() {
  return (
    <AdminShell view="quotes" wide>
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
    window.history.pushState(null, "", id ? `?id=${id}` : window.location.pathname);
    window.scrollTo({ top: 0 });
  };

  useEffect(() => {
    const sync = () => setSelId(new URLSearchParams(window.location.search).get("id"));
    window.addEventListener("popstate", sync);
    return () => window.removeEventListener("popstate", sync);
  }, []);

  const serviceNameDe = (key: string) => {
    if ((BUILTIN_SERVICES as readonly string[]).includes(key)) return GERMAN_SERVICE[key as (typeof BUILTIN_SERVICES)[number]];
    const custom = services.data?.find((s) => s.key === key);
    return custom?.name.de || custom?.name[locale] || key;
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
      matchesText(query, q.number, q.requestReference ?? "", q.customerName, q.company, q.customerEmail, q.customerPhone, q.address),
  );
  const rows = filtered.filter((q) => inTab(q, tab));
  const sel = quotes.find((q) => q.id === selId) ?? null;
  const fd = (day: string) => new Date(`${day}T12:00:00`).toLocaleDateString(loc, { weekday: "short", day: "numeric", month: "short" });

  if (sel) {
    return (
      <Detail
        key={sel.id}
        quote={sel}
        mayWrite={mayWrite}
        teams={(teams.data?.teams ?? []).filter((t) => t.isActive !== false).map((t) => t.name)}
        bookingSetup={bookingSetup}
        serviceName={serviceName}
        serviceNameDe={serviceNameDe}
        onBack={() => select(null)}
        onChange={setQuote}
        onDeleted={() => {
          queryClient.setQueryData<{ quotes: Quote[] }>(["admin", "sales-quotes"], (current) =>
            current ? { quotes: current.quotes.filter((row) => row.id !== sel.id) } : current,
          );
          select(null);
        }}
      />
    );
  }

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
                <Icon d={ICONS.plus} size={14} width={2.4} />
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
                        <Icon d={type === "private" ? ICONS.customer : ICONS.company} size={16} width={1.9} />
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

      <div style={{ ...card, padding: 0, overflow: "hidden" }}>
        <div className={css.qHead}>
          <span>{tx("colNumber")}</span>
          <span>{tx("colCustomer")}</span>
          <span>{tx("colServices")}</span>
          <span>{tx("colVisit")}</span>
          <span style={{ textAlign: "end" }}>{tx("colTotal")}</span>
          <span style={{ textAlign: "end" }}>{tx("colStatus")}</span>
        </div>
        {list.isLoading
          ? [0, 1, 2, 3].map((i) => <div key={i} className="a-skel" style={{ height: 56, margin: 10, borderRadius: 8 }} />)
          : rows.map((q) => {
              const c = ST[q.status];
              const names = servicesOf(q);
              return (
                <button key={q.id} type="button" className={css.qRow} onClick={() => select(q.id)}>
                  <span className={css.qHide} style={{ display: "flex", flexDirection: "column", gap: 2 }}>
                    <b style={{ fontSize: 12.5, fontWeight: 650, fontVariantNumeric: "tabular-nums" }}>
                      <bdi>{q.number}</bdi>
                    </b>
                    <small style={{ fontSize: 11, color: "#92958e" }}>{new Date(q.createdAt).toLocaleDateString(loc, { day: "numeric", month: "short", year: "numeric" })}</small>
                  </span>
                  <span style={{ display: "flex", alignItems: "center", gap: 10, minWidth: 0 }}>
                    <span style={{ width: 34, height: 34, borderRadius: 8, background: "#f1f3f5", color: "#4a514d", display: "grid", placeItems: "center", flex: "none" }}>
                      <Icon d={q.customerType === "business" ? ICONS.company : ICONS.customer} size={16} width={1.9} />
                    </span>
                    <span style={{ display: "flex", flexDirection: "column", gap: 2, minWidth: 0 }}>
                      <b style={{ fontSize: 13, fontWeight: 600, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{q.company || q.customerName || tx("unnamed")}</b>
                      <small style={{ fontSize: 11.5, color: "#737870", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                        <bdi>{q.number}</bdi>
                        {q.requestReference ? (
                          <>
                            {" · "}
                            <bdi>{q.requestReference}</bdi>
                          </>
                        ) : null}
                        {" · "}
                        {tx(`t_${q.customerType}`)}
                        {q.address ? (
                          <>
                            {" · "}
                            <bdi>{q.address}</bdi>
                          </>
                        ) : null}
                      </small>
                    </span>
                  </span>
                  <span className={css.qHide} style={{ fontSize: 12.5, color: names ? "#4a514d" : "#92958e", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{names || tx("noService")}</span>
                  <span className={css.qHide} style={{ fontSize: 12.5, color: q.visitDate ? "#4a514d" : "#92958e" }}>{q.visitDate ? `${fd(q.visitDate)} · ${q.visitTime ?? ""}` : "—"}</span>
                  <b className={css.qHide} style={{ fontSize: 13, fontWeight: 650, fontVariantNumeric: "tabular-nums", textAlign: "end" }}>
                    <bdi>{q.lines.length ? money(grossOf(q.lines, vatOf(q))) : "—"}</bdi>
                  </b>
                  <span style={{ justifySelf: "end", padding: "4px 10px", borderRadius: 999, background: c[0], color: c[1], fontSize: 11, fontWeight: 650, whiteSpace: "nowrap" }}>{tx(`s_${q.status}`)}</span>
                </button>
              );
            })}
        {!list.isLoading && rows.length === 0 ? <p style={{ padding: "30px 12px", textAlign: "center", color: "#737870", fontSize: 13 }}>{tx(quotes.length > 0 ? "fNone" : "none")}</p> : null}
      </div>
    </section>
  );
}

interface Draft {
  customerFirstName: string;
  customerLastName: string;
  company: string;
  customerEmail: string;
  customerPhone: string;
  needs: string;
  visitNote: string;
  visitBy: string;
  visitDate: string;
  visitTime: string;
  validUntil: string;
}

const draftOf = (q: Quote): Draft => ({
  customerFirstName: q.customerFirstName ?? splitName(q.customerName).first,
  customerLastName: q.customerLastName ?? splitName(q.customerName).last,
  company: q.company ?? "",
  customerEmail: q.customerEmail ?? "",
  customerPhone: q.customerPhone ?? "",
  needs: q.needs ?? "",
  visitNote: q.visitNote ?? "",
  visitBy: q.visitBy ?? "",
  visitDate: q.visitDate ?? "",
  visitTime: q.visitTime ?? "10:00",
  validUntil: q.validUntil ?? "",
});

const SECTIONS = [
  { id: "q-customer", icon: ICONS.customer },
  { id: "q-addresses", icon: ICONS.pin },
  { id: "q-services", icon: ICONS.services },
  { id: "q-prices", icon: ICONS.price },
  { id: "q-files", icon: ICONS.files },
  { id: "q-visit", icon: ICONS.visit },
] as const;

function Detail({
  quote,
  mayWrite,
  teams,
  bookingSetup,
  serviceName,
  serviceNameDe,
  onBack,
  onChange,
  onDeleted,
}: {
  quote: Quote;
  mayWrite: boolean;
  teams: string[];
  bookingSetup: BookingSetup;
  serviceName: (key: string | null) => string;
  serviceNameDe: (key: string) => string;
  onBack: () => void;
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
  const [plan, setPlan] = useState<Plan>(() => bookingPlan(quote.booking, quote.service));
  const planRef = useRef(plan);
  const [otherWho, setOtherWho] = useState(false);
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const chain = useRef<Promise<unknown>>(Promise.resolve());

  const vat = vatOf(quote);
  const parsed = parseLines(lines);
  const net = r2(netOf(parsed));
  const gross = grossOf(parsed, vat);
  const chosen = chosenServices(plan);
  const from = primaryAddress(plan)?.text ?? quote.address ?? "";
  const to = plan.addresses.to?.text ?? "";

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

  const adoptPlan = (next: Plan, extra: Record<string, unknown> = {}) => {
    planRef.current = next;
    setPlan(next);
    return save({ booking: next, address: primaryAddress(next)?.text ?? "", ...extra });
  };
  const changePlan = (update: (current: Plan) => Plan) => void adoptPlan(update(planRef.current));

  const saveText = (key: keyof Draft) => {
    const value = draft[key].trim();
    if (key === "customerFirstName" || key === "customerLastName") {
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
    const key = (list: Line[]) => JSON.stringify(list.map((l) => [l.description, l.qty, l.unitNet, l.service ?? null]));
    if (key(parseLines(next)) !== key(quote.lines)) void save({ lines: parseLines(next) });
  };

  const [jobDate, setJobDate] = useState("");
  const [jobTime, setJobTime] = useState("");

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
              : /job date|not available|public holiday/i.test(message)
                ? tx("jobDateBad")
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
      const html = angebotHtml({ ...quote, lines: parsed }, company, { from, to, services: chosen, groupName: serviceNameDe });
      const url = URL.createObjectURL(new Blob([html], { type: "text/html" }));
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
  const business = quote.customerType === "business";
  const who = quote.company || quote.customerName || tx("unnamed");
  const sectionTitle: Record<(typeof SECTIONS)[number]["id"], string> = {
    "q-customer": business ? tx("companySection") : tx("customer"),
    "q-addresses": tx("secAddresses"),
    "q-services": tx("secServices"),
    "q-prices": tx("secPrices"),
    "q-files": tx("files"),
    "q-visit": tx("visit"),
  };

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
    <section data-screen-label="Quote" style={{ display: "flex", flexDirection: "column", gap: 18 }}>
      <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        <button type="button" onClick={onBack} style={{ alignSelf: "flex-start", display: "inline-flex", alignItems: "center", gap: 6, padding: 0, border: 0, background: "transparent", color: "#737870", fontSize: 12.5, fontWeight: 600 }}>
          <span style={{ display: "grid", transform: rtl ? "scaleX(-1)" : undefined }}>
            <Icon d={ICONS.back} size={14} width={2.2} />
          </span>
          {tx("back")}
        </button>
        <div style={{ display: "flex", alignItems: "flex-end", justifyContent: "space-between", gap: 16, flexWrap: "wrap" }}>
          <div style={{ display: "flex", flexDirection: "column", gap: 6, minWidth: 0 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
              <h1 style={{ fontSize: 28, fontWeight: 600, letterSpacing: "var(--a-ls-h1)", lineHeight: 1.2 }}>{who}</h1>
              <span style={{ padding: "4px 12px", borderRadius: 999, background: c[0], color: c[1], fontSize: 12, fontWeight: 650 }}>{tx(`s_${quote.status}`)}</span>
            </div>
            <small style={{ fontSize: 12, color: "#737870" }}>
              <bdi style={{ fontWeight: 650, color: "#252b28", fontVariantNumeric: "tabular-nums" }}>{quote.number}</bdi> · {tx("createdOn")} {new Date(quote.createdAt).toLocaleDateString(loc, { day: "numeric", month: "short", year: "numeric" })} ·{" "}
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
              {quote.leadId ? (
                <>
                  {" · "}
                  <button type="button" onClick={() => router.push(`/${locale}${ADMIN_PATHS.inbox}?id=${quote.leadId}`)} style={{ padding: 0, border: 0, background: "transparent", color: "#d71635", fontSize: 12, fontWeight: 600 }}>
                    {tx("fromLead")} {rtl ? "‹" : "›"}
                  </button>
                </>
              ) : null}
            </small>
          </div>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <button type="button" className={css.line} onClick={() => void onPrint()} style={button}>
              <Icon d="M6 9V3h12v6M6 18H4v-7h16v7h-2M7 14h10v7H7z" size={15} width={2} />
              {tx("print")}
            </button>
            {canEdit && ["request", "visit", "sent"].includes(quote.status) ? (
              <button type="button" className={css.red} disabled={busy} onClick={onSend} style={{ ...button, padding: "0 16px", border: "1px solid #d71635", background: "#d71635", color: "#ffffff" }}>
                <Icon d="M22 2L11 13M22 2l-7 20-4-9-9-4z" size={15} width={2} />
                {quote.status === "sent" ? tx("resend") : tx("send")}
              </button>
            ) : null}
          </div>
        </div>
      </div>

      {quote.status !== "declined" ? (
        <div style={{ ...card, padding: "16px 22px", display: "flex", alignItems: "flex-start" }}>
          {STAGES.map((stage, i) => {
            const done = i <= si;
            return (
              <div key={stage} style={{ flex: 1, display: "flex", flexDirection: "column", gap: 6, minWidth: 0 }}>
                <div style={{ display: "flex", alignItems: "center" }}>
                  <span style={{ width: 26, height: 26, borderRadius: "50%", border: `1.5px solid ${done ? "#d71635" : "#cfd3cb"}`, background: done ? "#d71635" : "#ffffff", color: done ? "#ffffff" : "#92958e", display: "grid", placeItems: "center", fontSize: 11.5, fontWeight: 700, flex: "none" }}>{i + 1}</span>
                  {i < STAGES.length - 1 ? <span style={{ flex: 1, height: 2, margin: "0 8px", borderRadius: 2, background: i < si ? "#d71635" : "#e3e5de" }} /> : null}
                </div>
                <small style={{ fontSize: 11.5, fontWeight: 600, color: done ? "#252b28" : "#92958e", paddingInlineEnd: 6 }}>{tx(`s_${stage}`)}</small>
              </div>
            );
          })}
        </div>
      ) : null}

      <div className={css.detailGrid}>
        <div style={{ display: "flex", flexDirection: "column", gap: 18, minWidth: 0 }}>
          <Section id="q-customer" icon={business ? ICONS.company : ICONS.customer} title={sectionTitle["q-customer"]}>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(min(100%,200px),1fr))", gap: 12 }}>
              {business ? text("company", tx("companyName")) : null}
              {text("customerFirstName", business ? `${tx("contact")} · ${tx("firstName")}` : tx("firstName"))}
              {text("customerLastName", business ? `${tx("contact")} · ${tx("lastName")}` : tx("lastName"))}
              {text("customerEmail", tx("email"), { type: "email" })}
              {text("customerPhone", tx("phone"), { type: "tel" })}
            </div>
            <label style={fieldLabel}>
              {tx("needs")}
              <textarea dir="auto" rows={3} value={draft.needs} readOnly={!canEdit} onChange={(event) => setDraft((d) => ({ ...d, needs: event.target.value }))} onBlur={() => saveText("needs")} style={textArea} />
            </label>
          </Section>

          <Section id="q-addresses" icon={ICONS.pin} title={sectionTitle["q-addresses"]}>
            <QuoteAddresses plan={plan} legacy={quote.address} canEdit={canEdit} onChange={changePlan} />
          </Section>

          <Section id="q-services" icon={ICONS.services} title={sectionTitle["q-services"]}>
            <BookingServices plan={plan} serviceName={serviceName} canEdit={canEdit} onOpen={() => setEditing(true)} />
            {editing ? (
              <BookingEditor
                initial={plan}
                setup={bookingSetup}
                number={quote.number}
                canEdit={canEdit}
                onSave={(next) => adoptPlan(next, { service: mainService(next) })}
                onClose={() => setEditing(false)}
              />
            ) : null}
          </Section>

          <Section
            id="q-prices"
            icon={ICONS.price}
            title={sectionTitle["q-prices"]}
            aside={
              <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 12, color: "#737870" }}>
                {tx("valid")}
                <input dir="auto" type="date" value={draft.validUntil} disabled={!canEdit} onChange={(event) => setDraft((d) => ({ ...d, validUntil: event.target.value }))} onBlur={() => saveText("validUntil")} style={{ ...input, height: 34 }} />
              </label>
            }
          >
            <QuotePrices lines={lines} services={chosen} serviceName={(key) => serviceName(key)} canEdit={canEdit} vat={vat} onLines={setLines} onCommit={saveLines} />
          </Section>

          <Section id="q-files" icon={ICONS.files} title={sectionTitle["q-files"]}>
            <QuoteFiles quote={quote} canEdit={canEdit} onChange={onChange} />
          </Section>

          <Section id="q-visit" icon={ICONS.visit} title={sectionTitle["q-visit"]}>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(min(100%,160px),1fr))", gap: 12 }}>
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
          </Section>
        </div>

        <aside className={css.aside}>
          <div style={{ ...card, padding: "18px 20px", display: "flex", flexDirection: "column", gap: 14 }}>
            <b style={{ fontSize: 14, fontWeight: 650 }}>{tx("summary")}</b>
            <div style={{ display: "flex", flexDirection: "column", gap: 4, fontSize: 12.5 }}>
              <b style={{ fontSize: 13.5, fontWeight: 650 }}>{who}</b>
              {quote.company && quote.customerName ? <span style={{ color: "#4a514d" }}>{quote.customerName}</span> : null}
              {quote.customerEmail ? (
                <span style={{ color: "#4a514d" }}>
                  <bdi>{quote.customerEmail}</bdi>
                </span>
              ) : null}
              {quote.customerPhone ? (
                <span style={{ color: "#4a514d" }}>
                  <bdi>{quote.customerPhone}</bdi>
                </span>
              ) : null}
            </div>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
              {chosen.length ? (
                chosen.map((key) => (
                  <span key={key} style={{ padding: "4px 10px", borderRadius: 999, background: "#f5f5f0", fontSize: 11.5, fontWeight: 600 }}>
                    {serviceName(key)}
                  </span>
                ))
              ) : (
                <small style={{ color: "#92958e", fontSize: 12 }}>{tx("noService")}</small>
              )}
            </div>
            <div style={{ display: "flex", flexDirection: "column", gap: 6, fontSize: 12.5 }}>
              {[
                ["A", from],
                ["B", to],
              ]
                .filter(([, value]) => value)
                .map(([badge, value]) => (
                  <span key={badge} style={{ display: "flex", alignItems: "flex-start", gap: 8, color: "#4a514d" }}>
                    <span style={{ width: 20, height: 20, borderRadius: "50%", background: badge === "A" ? "#d71635" : "#252b28", color: "#ffffff", display: "grid", placeItems: "center", fontSize: 10.5, fontWeight: 700, flex: "none" }}>{badge}</span>
                    <bdi>{value}</bdi>
                  </span>
                ))}
              {!from && !to ? <small style={{ color: "#92958e", fontSize: 12 }}>{tx("noAddress")}</small> : null}
            </div>
            <div style={{ display: "flex", flexDirection: "column", gap: 6, paddingTop: 12, borderTop: "1px solid #eceee9", fontSize: 12.5 }}>
              <Sum label={tx("net")} value={money(net)} />
              <Sum label={tx("vat", { n: String(vat) })} value={money(gross - net)} />
              <Sum label={tx("gross")} value={money(gross)} strong />
              {quote.validUntil ? (
                <small style={{ color: "#737870", fontSize: 11.5 }}>
                  {tx("valid")} {new Date(`${quote.validUntil}T12:00:00`).toLocaleDateString(loc, { day: "numeric", month: "short", year: "numeric" })}
                </small>
              ) : null}
            </div>
          </div>

          <div style={{ ...card, padding: "16px 18px", display: "flex", flexDirection: "column", gap: 8 }}>
            <b style={{ fontSize: 14, fontWeight: 650, marginBottom: 2 }}>{tx("actions")}</b>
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
            {canEdit && ["request", "visit", "sent"].includes(quote.status) ? (
              <button type="button" className={css.red} disabled={busy} onClick={onSend} style={{ ...button, justifyContent: "center", border: "1px solid #d71635", background: "#d71635", color: "#ffffff" }}>
                <Icon d="M22 2L11 13M22 2l-7 20-4-9-9-4z" size={15} width={2} />
                {quote.status === "sent" ? tx("resend") : tx("send")}
              </button>
            ) : null}
            {canEdit && quote.status === "sent" ? (
              <>
                {!quote.orderId ? (
                  <div style={{ display: "flex", flexDirection: "column", gap: 5 }}>
                    <span style={{ fontSize: 11.5, color: "#737870" }}>{tx("jobDate")}</span>
                    <div style={{ display: "flex", gap: 6 }}>
                      <input type="date" value={jobDate} onChange={(event) => setJobDate(event.target.value)} aria-label={tx("jobDate")} style={{ flex: 1, height: 38, padding: "0 10px", border: "1px solid #cfd3cb", borderRadius: 6, fontSize: 13 }} />
                      <input type="time" value={jobTime} onChange={(event) => setJobTime(event.target.value)} aria-label={tx("jobDate")} step={900} style={{ width: 110, height: 38, padding: "0 10px", border: "1px solid #cfd3cb", borderRadius: 6, fontSize: 13 }} />
                    </div>
                    <small style={{ fontSize: 11, color: "#92958e" }}>{tx("jobDateHint")}</small>
                  </div>
                ) : null}
                <button
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    void act(
                      "accept",
                      (fresh, order) => tx("orderT", { r: order?.reference ?? fresh.order?.reference ?? "" }),
                      jobDate ? { scheduledDate: jobDate, ...(jobTime ? { scheduledTime: jobTime } : {}) } : {},
                    )
                  }
                  style={{ ...button, justifyContent: "center", border: "1px solid #3f705a", background: "#edf5ed", color: "#2f5a47" }}
                >
                  {tx("accept")}
                </button>
                <button type="button" disabled={busy} onClick={() => void act("decline", () => tx("declinedT"))} style={{ ...button, justifyContent: "center", color: "#4a514d" }}>
                  {tx("decline")}
                </button>
              </>
            ) : null}
            {canEdit && (quote.status === "accepted" || quote.status === "declined") ? (
              <button type="button" disabled={busy} onClick={() => void act("reopen", () => tx("reopenedT"))} style={{ ...button, justifyContent: "center" }}>
                {tx("reopen")}
              </button>
            ) : null}
            {quote.order ? (
              <button type="button" onClick={() => router.push(`/${locale}${ADMIN_PATHS.orders}/${quote.order!.id}`)} style={{ ...button, justifyContent: "center", border: "1px solid #3f705a", background: "#edf5ed", color: "#2f5a47" }}>
                <Icon d="M1 6h13v10H1zM14 9h4l3 3v4h-7M5.5 19a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM17.5 19a2 2 0 1 0 0-4 2 2 0 0 0 0 4z" size={15} width={2} />
                {tx("openOrder")} · <bdi>{quote.order.reference}</bdi>
              </button>
            ) : null}
            <button type="button" className={css.line} onClick={() => void onPrint()} style={{ ...button, justifyContent: "center" }}>
              <Icon d="M6 9V3h12v6M6 18H4v-7h16v7h-2M7 14h10v7H7z" size={15} width={2} />
              {tx("print")}
            </button>
            {canEdit ? (
              <button type="button" onClick={() => void onDelete()} style={{ minHeight: 34, padding: "0 4px", border: 0, background: "transparent", color: "#b7122b", fontSize: 12, fontWeight: 600 }}>
                {tx("remove")}
              </button>
            ) : null}
          </div>

          <nav aria-label={tx("jump")} className={css.jumpCard} style={{ ...card, padding: 8 }}>
            {SECTIONS.map((section) => (
              <button key={section.id} type="button" className={css.jump} onClick={() => document.getElementById(section.id)?.scrollIntoView({ behavior: "smooth", block: "start" })}>
                <span style={{ color: "#d71635", display: "grid" }}>
                  <Icon d={section.icon} size={15} width={2} />
                </span>
                {sectionTitle[section.id]}
              </button>
            ))}
          </nav>
        </aside>
      </div>
    </section>
  );
}

const sizeOf = (bytes: number) => (bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`);
const isPdf = (file: QuoteFile) => file.contentType === "application/pdf" || /\.pdf$/i.test(file.name);
const ACCEPT_PDF = "application/pdf,.pdf";
const ACCEPT_ANY = "application/pdf,.pdf,.xlsx,.xls,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel,text/csv";
const allowedName = (kind: FileKind, name: string) => (kind === "company" ? /\.pdf$/i.test(name) : /\.(pdf|xlsx|xls|csv)$/i.test(name));

function QuoteFiles({ quote, canEdit, onChange }: { quote: Quote; canEdit: boolean; onChange: (quote: Quote) => void }) {
  const { sdk } = useApi();
  const tx = useText(TEXT);
  const toast = useToast();
  const [busyKind, setBusyKind] = useState<FileKind | null>(null);
  const inputs = useRef<Record<FileKind, HTMLInputElement | null>>({ company: null, attachment: null });

  const upload = async (kind: FileKind, file: File) => {
    const refused = kind === "company" ? tx("onlyPdf") : tx("onlyPdfExcel");
    if (!allowedName(kind, file.name)) return toast(refused);
    if (file.size > FILE_MAX_BYTES) return toast(tx("tooBig"));
    setBusyKind(kind);
    try {
      const form = new FormData();
      form.append("file", file);
      const { quote: fresh } = await sdk.http.post<{ quote: Quote }>(`/api/sales-quotes/${quote.id}/files`, form, { query: { kind }, timeoutMs: 120_000 });
      onChange(fresh);
    } catch (error) {
      toast(error instanceof ApiError && error.status === 413 ? tx("tooBig") : error instanceof ApiError && error.status === 422 ? refused : tx("failed"));
    } finally {
      setBusyKind(null);
    }
  };

  const fetchFile = async (file: QuoteFile) => {
    const path = `/api/sales-quotes/${quote.id}/files/${file.id}`;
    const get = (token: string) => fetch(`${API_URL}${path}`, { headers: token ? { Authorization: `Bearer ${token}` } : {}, credentials: "include" });
    let response = await get(sdk.http.getAccessToken());
    if (response.status === 401) {
      const renewed = await sdk.http.renewAccessToken();
      if (renewed) response = await get(renewed);
    }
    if (!response.ok) throw new Error(String(response.status));
    return new Blob([await response.arrayBuffer()], { type: file.contentType || "application/octet-stream" });
  };

  const open = async (file: QuoteFile) => {
    if (!isPdf(file)) {
      try {
        const url = URL.createObjectURL(await fetchFile(file));
        const link = document.createElement("a");
        link.href = url;
        link.download = file.name;
        link.click();
        setTimeout(() => URL.revokeObjectURL(url), 60_000);
      } catch {
        toast(tx("failed"));
      }
      return;
    }
    const w = window.open("", "_blank");
    if (!w) return toast(tx("popup"));
    try {
      const url = URL.createObjectURL(await fetchFile(file));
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
      <div key={kind} style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
          <span style={{ fontSize: 12, fontWeight: 600, color: "#4a514d" }}>{label}</span>
          {canEdit ? (
            <>
              <input
                ref={(element) => {
                  inputs.current[kind] = element;
                }}
                type="file"
                accept={kind === "company" ? ACCEPT_PDF : ACCEPT_ANY}
                hidden
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  event.target.value = "";
                  if (file) void upload(kind, file);
                }}
              />
              <button type="button" className={css.line} disabled={busyKind !== null} onClick={() => inputs.current[kind]?.click()} style={{ ...button, gap: 6, minHeight: 34, padding: "0 12px" }}>
                <Icon d="M12 16V4M7 9l5-5 5 5M4 20h16" size={13} width={2.2} />
                {busyKind === kind ? tx("uploading") : kind === "company" ? (files.length ? tx("replace") : tx("upload")) : tx("uploadAny")}
              </button>
            </>
          ) : null}
        </div>
        {files.length === 0 ? (
          <p style={{ padding: 14, border: "1px dashed #cfd3cb", borderRadius: 8, textAlign: "center", color: "#92958e", fontSize: 12 }}>{tx("noFile")}</p>
        ) : (
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill,minmax(min(100%,260px),1fr))", gap: 8 }}>
            {files.map((file) => {
              const pdf = isPdf(file);
              return (
                <div key={file.id} style={{ display: "flex", alignItems: "center", gap: 10, padding: "10px 12px", border: "1px solid #eceee9", borderRadius: 8, background: "#ffffff" }}>
                  <span style={{ width: 34, height: 34, borderRadius: 8, background: pdf ? "#fff1f3" : "#edf5ed", color: pdf ? "#d71635" : "#2f7a4f", display: "grid", placeItems: "center", flex: "none" }}>
                    <Icon d={pdf ? ICONS.doc : ICONS.sheet} size={16} width={1.9} />
                  </span>
                  <span style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 1 }}>
                    <button
                      type="button"
                      title={pdf ? tx("openFile") : tx("download")}
                      onClick={() => void open(file)}
                      style={{ padding: 0, border: 0, background: "transparent", textAlign: "start", color: "#252b28", fontSize: 12.5, fontWeight: 600, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}
                    >
                      <bdi>{file.name}</bdi>
                    </button>
                    <small style={{ color: "#92958e", fontSize: 11 }}>
                      <bdi>{sizeOf(file.bytes)}</bdi> · {pdf ? tx("openFile") : tx("download")}
                    </small>
                  </span>
                  {canEdit ? (
                    <button
                      type="button"
                      className={css.del}
                      aria-label={tx("removeFile")}
                      onClick={() => void remove(file)}
                      style={{ width: 28, height: 28, display: "grid", placeItems: "center", border: 0, borderRadius: 6, background: "transparent", color: "#92958e", padding: 0, flex: "none" }}
                    >
                      <Icon d={ICONS.close} size={14} width={2.2} />
                    </button>
                  ) : null}
                </div>
              );
            })}
          </div>
        )}
      </div>
    );
  };

  const photos = quote.files.filter((file) => (file.kind as string) === "photo");
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      {photos.length > 0 ? (
        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          <span style={{ fontSize: 12, fontWeight: 600, color: "#4a514d" }}>
            {tx("customerPhotos")} · {photos.length}
          </span>
          <PhotoGrid sdk={sdk} photos={photos.map((file) => ({ id: file.id, name: file.name, path: `/api/sales-quotes/${quote.id}/files/${file.id}` }))} />
        </div>
      ) : null}
      {quote.customerType === "business" ? group("company", tx("companyFile")) : null}
      {group("attachment", tx("attachments"))}
    </div>
  );
}

// ── The printed Angebot ───────────────────────────────────────────────────

const esc = (value: unknown) =>
  String(value ?? "").replace(/[&<>"]/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[ch]!);
const deDate = (value: string | number | Date) => new Date(typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) ? `${value}T12:00:00` : value).toLocaleDateString("de-DE");
const rate = (value: number) => String(value).replace(".", ",");

function angebotHtml(q: Quote, co: Company, extra: { from: string; to: string; services: string[]; groupName: (key: string) => string }): string {
  const vat = vatOf(q);
  const net = r2(netOf(q.lines));
  const gross = grossOf(q.lines, vat);
  const logo = new URL(logoSrc(co.logo), window.location.origin).href;
  const name = [co.name, co.legalForm && !co.name.includes(co.legalForm) ? co.legalForm : ""].filter(Boolean).join(" ");
  const row = (l: Line) => `<tr><td>${esc(l.description || "—")}</td><td class="r">${euroDe(l.qty * l.unitNet)}</td></tr>`;
  const grouped = q.lines.some((l) => l.service && extra.services.includes(l.service));
  const rows = grouped
    ? [...extra.services, null]
        .map((key) => {
          const lines = q.lines.filter((l) => (key ? l.service === key : !l.service || !extra.services.includes(l.service)));
          if (lines.length === 0) return "";
          return `<tr class="g"><td colspan="2">${esc(key ? extra.groupName(key) : "Weitere Positionen")}</td></tr>${lines.map(row).join("")}<tr class="s"><td>Zwischensumme</td><td class="r">${euroDe(netOf(lines))}</td></tr>`;
        })
        .join("")
    : q.lines.map(row).join("");
  const places = extra.from && extra.to ? `<br>Von: ${esc(extra.from)}<br>Nach: ${esc(extra.to)}` : extra.from ? `<br>Leistungsort: ${esc(extra.from)}` : extra.to ? `<br>Nach: ${esc(extra.to)}` : "";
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
.g td{padding-top:16px;font-weight:700;font-size:13px;color:#d71635;border-bottom:1px solid #252b28}.s td{color:#4a514d;font-weight:600;border-bottom:2px solid #e3e5de}
footer{margin-top:40px;padding-top:14px;border-top:1px solid #e3e5de;display:grid;grid-template-columns:repeat(3,1fr);gap:18px;font-size:10.5px;color:#4a514d}
@media print{body{margin:18mm 16mm}}
</style></head><body>
<header>${logo ? `<img src="${esc(logo)}" alt="${esc(co.name)}">` : `<b style="font-size:20px;color:#d71635">${esc(co.name)}</b>`}<div style="text-align:right"><h1>Angebot</h1><small>${esc(q.number)}</small></div></header>
<div class="grid"><div><small>${esc(name)}${co.address ? ` · ${esc(co.address)}` : ""}</small><p style="margin-top:8px"><b>${esc(q.company || q.customerName)}</b>${q.company && q.customerName ? `<br>${esc(q.customerName)}` : ""}${places}</p></div>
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
