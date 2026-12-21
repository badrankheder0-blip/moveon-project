"use client";

import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useState, type CSSProperties } from "react";

import { AdminShell, useToast } from "@/app/components/admin/AdminShell";
import { useDrafts } from "@/lib/admin/drafts";
import { defineText, useText } from "@/lib/admin/text";
import { useApi } from "@/lib/api";
import { useI18n } from "@/lib/i18n/provider";
import { ADMIN_PATHS } from "@/lib/admin/nav";
import { AddRow, CrewOptionsEditor, LiveInput, TeamsEditor, X, useFleet } from "@/app/components/admin/crew-editors";

import { errorText, useSiteSettingsDrafts } from "../inhalte/_lib/cms";
import { KIT_TEXT, UploadIcon, kit, useMediaDialog } from "../inhalte/_lib/ui";

/**
 * Settings: the logo, VAT, the company's details, the service areas, and
 * the teams and vehicles orders are assigned to — the admin prototype's
 * Settings screen.
 *
 * Logo, company and areas are `site_settings` rows drafted as "settings";
 * VAT is the rate card's `vat_percent`, drafted as "pricing". Both go live
 * with the frame's "Save & publish". Teams and vehicles save at once through
 * `/api/fleet`, because orders point at them.
 */

const TEXT = defineText({
  title: { de: "Einstellungen", en: "Settings", ar: "الإعدادات", tr: "Ayarlar" },
  sub: { de: "Logo, Steuer, Servicegebiete, Teams und Fahrzeuge.", en: "Logo, tax, service areas, teams and vehicles.", ar: "الشعار والضريبة ومناطق الخدمة والفرق والسيارات.", tr: "Logo, vergi, hizmet bölgeleri, ekipler ve araçlar." },
  logo: { de: "Logo", en: "Logo", ar: "الشعار", tr: "Logo" },
  logoFull: { de: "Vollständiges Logo", en: "Full logo", ar: "الشعار الكامل", tr: "Tam logo" },
  logoFullSub: { de: "Kopfzeile jeder Seite.", en: "Header of every page.", ar: "يظهر في أعلى كل صفحة.", tr: "Her sayfanın üst kısmı." },
  logoMark: { de: "Symbol", en: "Symbol", ar: "الرمز", tr: "Sembol" },
  logoMarkSub: { de: "Kleines Zeichen auf kompakten Bildschirmen.", en: "Small mark on compact screens.", ar: "علامة صغيرة للشاشات الصغيرة.", tr: "Küçük ekranlarda küçük işaret." },
  none: { de: "Standard", en: "Default", ar: "الافتراضي", tr: "Varsayılan" },
  imgHint: { de: "JPG, PNG, WebP oder AVIF · oder eine Bildadresse", en: "JPG, PNG, WebP or AVIF · or an image address", ar: "JPG أو PNG أو WebP أو AVIF · أو رابط صورة", tr: "JPG, PNG, WebP veya AVIF · ya da bir görsel adresi" },
  company: { de: "Firmendaten", en: "Company details", ar: "بيانات الشركة", tr: "Şirket bilgileri" },
  companyName: { de: "Firmenname", en: "Company name", ar: "اسم الشركة", tr: "Şirket adı" },
  email: { de: "E-Mail", en: "Email", ar: "البريد الإلكتروني", tr: "E-posta" },
  phone: { de: "Telefon", en: "Phone", ar: "الهاتف", tr: "Telefon" },
  whatsapp: { de: "WhatsApp-Nummer (grüner Button auf der Website)", en: "WhatsApp number (green button on the website)", ar: "رقم WhatsApp (الزر الأخضر على الموقع)", tr: "WhatsApp numarası (sitedeki yeşil düğme)" },
  address: { de: "Adresse", en: "Address", ar: "العنوان", tr: "Adres" },
  legalForm: { de: "Rechtsform", en: "Legal form", ar: "الشكل القانوني", tr: "Hukuki yapı" },
  register: { de: "Handelsregister (Gericht & Nummer)", en: "Commercial register (court & number)", ar: "السجل التجاري (المحكمة والرقم)", tr: "Ticaret sicili (mahkeme ve numara)" },
  managingDirector: { de: "Geschäftsführung", en: "Managing director", ar: "المدير العام (Geschäftsführung)", tr: "Genel müdür" },
  vatId: { de: "USt-IdNr.", en: "VAT ID (USt-IdNr.)", ar: "رقم ضريبة القيمة المضافة (USt-IdNr.)", tr: "KDV no. (USt-IdNr.)" },
  taxNumber: { de: "Steuernummer", en: "Tax number (Steuernummer)", ar: "الرقم الضريبي (Steuernummer)", tr: "Vergi numarası (Steuernummer)" },
  iban: { de: "IBAN", en: "IBAN", ar: "IBAN", tr: "IBAN" },
  bic: { de: "BIC", en: "BIC", ar: "BIC", tr: "BIC" },
  bank: { de: "Bank", en: "Bank", ar: "البنك", tr: "Banka" },
  paymentTerm: { de: "Zahlungsziel (Tage)", en: "Payment term (days)", ar: "مهلة الدفع (أيام)", tr: "Ödeme vadesi (gün)" },
  confirmHours: { de: "Buchungen bestätigen innerhalb (Stunden)", en: "Confirm bookings within (hours)", ar: "تأكيد الحجوزات خلال (ساعات)", tr: "Rezervasyonları onaylama süresi (saat)" },
  confirmHint: {
    de: "„Bestätigen innerhalb“: Kunden sehen nach der Buchung oder Anfrage eine feste Frist („Bestätigung bis spätestens Mo., 14:00 Uhr“) – auf der Bestätigungsseite, in der E-Mail und im Konto. Sonntage und Feiertage werden übersprungen. Buchungen, die danach noch „In Prüfung“ sind, werden in der Auftragsliste rot markiert.",
    en: "“Confirm within”: after booking or sending a request, customers see a fixed deadline (“confirmation by Mon, 14:00”) on the done screen, in the email and in their account. Sundays and public holidays are skipped. Bookings still “in review” after it are marked red in the orders list.",
    ar: "«التأكيد خلال»: بعد الحجز أو إرسال الطلب يرى الزبون موعداً محدداً («التأكيد في موعد أقصاه الاثنين 14:00») في صفحة التأكيد وفي البريد وفي حسابه. تُتخطّى أيام الأحد والعطل الرسمية. الحجوزات التي تبقى «قيد المراجعة» بعده تُعلَّم بالأحمر في قائمة الطلبات.",
    tr: "“Onaylama süresi”: Müşteri rezervasyon veya talepten sonra sabit bir süre görür (“en geç Pzt 14:00’e kadar onay”) – onay sayfasında, e-postada ve hesabında. Pazar günleri ve resmî tatiller atlanır. Bu süreden sonra hâlâ “incelemede” olan rezervasyonlar sipariş listesinde kırmızı işaretlenir.",
  },
  cancelHours: { de: "Kostenlos stornierbar bis (Stunden vorher)", en: "Free cancellation up to (hours before)", ar: "إلغاء مجاني حتى (ساعات قبل الموعد)", tr: "Ücretsiz iptal (saat önce)" },
  cancelFee: { de: "Stornogebühr danach (€)", en: "Late cancellation fee (€)", ar: "رسوم الإلغاء المتأخر (€)", tr: "Geç iptal ücreti (€)" },
  dun2Days: { de: "1. Mahnung: Tage nach der Erinnerung", en: "1st dunning notice: days after the reminder", ar: "الإنذار الأول: أيام بعد التذكير", tr: "1. ihtar: hatırlatmadan sonra gün" },
  dun2Fee: { de: "1. Mahnung: Gebühr (€)", en: "1st dunning notice: fee (€)", ar: "الإنذار الأول: الرسوم (€)", tr: "1. ihtar: ücret (€)" },
  dun3Days: { de: "Letzte Mahnung: Tage nach der 1. Mahnung", en: "Final notice: days after the 1st", ar: "الإنذار الأخير: أيام بعد الأول", tr: "Son ihtar: 1. ihtardan sonra gün" },
  dun3Fee: { de: "Letzte Mahnung: Gebühr (€)", en: "Final notice: fee (€)", ar: "الإنذار الأخير: الرسوم (€)", tr: "Son ihtar: ücret (€)" },
  dunHint: { de: "Mahnwesen: Die Zahlungserinnerung geht 7 Tage nach Fälligkeit raus (Kundennachrichten), danach automatisch die 1. und die letzte Mahnung. Leer = 14 Tage und keine Gebühr; 0 Tage schaltet eine Stufe ab. Gebühren stehen in der Mahnung, nie auf der Rechnung.", en: "Dunning: the payment reminder goes out 7 days after the due date (Customer messages), then the first and final notices automatically. Empty = 14 days and no fee; 0 days switches a stage off. Fees are named in the notice, never put on the invoice.", ar: "الإنذارات: يُرسل التذكير بعد 7 أيام من الاستحقاق (رسائل الزبائن)، ثم الإنذار الأول والأخير تلقائياً. فارغ = 14 يوماً بلا رسوم؛ 0 أيام يوقف المرحلة. الرسوم تُذكر في الإنذار ولا تُضاف للفاتورة.", tr: "İhtar: ödeme hatırlatması vadeden 7 gün sonra gider (Müşteri mesajları), ardından 1. ve son ihtar otomatik gider. Boş = 14 gün ve ücretsiz; 0 gün aşamayı kapatır. Ücretler ihtarda belirtilir, faturaya eklenmez." },
  cancelHint: {
    de: "Gilt für neue Stornierungen sofort. Passen Sie auch den Text unter Inhalte → Stornierung an, damit die AGB dasselbe sagen.",
    en: "Applies to new cancellations at once. Update the text under Content → Cancellation too, so the terms say the same.",
    ar: "تسري على الإلغاءات الجديدة فوراً. عدّل أيضاً نص الإلغاء في المحتوى ← الإلغاء حتى تقول الشروط الشيء نفسه.",
    tr: "Yeni iptallere hemen uygulanır. Şartların aynı şeyi söylemesi için İçerik → İptal metnini de güncelleyin.",
  },
  invoiceHint: {
    de: "Erscheint im Impressum, auf Angeboten und Rechnungen. Telefon, E-Mail und Adresse gelten auch für die Website.",
    en: "Shown in the imprint, on quotes and on invoices. Phone, email and address are also the website's contact details.",
    ar: "تظهر في صفحة Impressum وعلى عروض الأسعار والفواتير. الهاتف والبريد الإلكتروني والعنوان هي أيضاً بيانات التواصل على الموقع.",
    tr: "Künyede, tekliflerde ve faturalarda görünür. Telefon, e-posta ve adres sitenin iletişim bilgileridir.",
  },
  invoiceTexts: { de: "Rechnungstexte", en: "Invoice wording", ar: "نصوص الفاتورة", tr: "Fatura metinleri" },
  social: { de: "Social Media", en: "Social media", ar: "وسائل التواصل الاجتماعي", tr: "Sosyal medya" },
  socialSub: {
    de: "Die Adressen Ihrer Profile. Jede ausgefüllte erscheint als Symbol unten auf jeder Seite der Website; ein leeres Feld blendet das Symbol aus.",
    en: "Your profiles' addresses. Each one filled in shows as an icon at the bottom of every website page; an empty field hides the icon.",
    ar: "روابط صفحاتك. كل رابط تكتبه يظهر كأيقونة أسفل كل صفحة في الموقع، والحقل الفارغ يُخفي الأيقونة.",
    tr: "Profillerinizin adresleri. Doldurulan her biri sitenin her sayfasının altında simge olarak görünür; boş alan simgeyi gizler.",
  },
  invoiceTextsSub: {
    de: "Diese Texte stehen auf jeder neuen Rechnung. {datum} wird durch das Fälligkeitsdatum ersetzt, {nummer} durch die Rechnungsnummer. Ein leeres Feld lässt den Text weg. Bereits erstellte Rechnungen bleiben unverändert.",
    en: "These texts appear on every new invoice. {datum} becomes the due date, {nummer} the invoice number. An empty field leaves the text out. Invoices already issued stay as they are.",
    ar: "هذه النصوص تظهر على كل فاتورة جديدة. {datum} يُستبدل بتاريخ الاستحقاق و{nummer} برقم الفاتورة. الحقل الفارغ يحذف النص. الفواتير الصادرة سابقاً لا تتغيّر.",
    tr: "Bu metinler her yeni faturada yer alır. {datum} vade tarihiyle, {nummer} fatura numarasıyla değiştirilir. Boş alan metni çıkarır. Daha önce kesilen faturalar değişmez.",
  },
  invoicePaymentText: { de: "Zahlungshinweis", en: "Payment text", ar: "نص الدفع", tr: "Ödeme metni" },
  invoiceClosingText: { de: "Schlusssatz", en: "Closing line", ar: "الجملة الختامية", tr: "Kapanış cümlesi" },
  tax: { de: "Steuer", en: "Tax", ar: "الضريبة", tr: "Vergi" },
  vat: { de: "Mehrwertsteuersatz", en: "VAT rate", ar: "نسبة ضريبة القيمة المضافة", tr: "KDV oranı" },
  vatHint: {
    de: "Preise enthalten die MwSt. Dieser Satz teilt netto und MwSt. auf Angeboten und Rechnungen.",
    en: "Prices include VAT. This rate splits net and VAT on quotes and invoices.",
    ar: "الأسعار شاملة الضريبة. تُستخدم هذه النسبة لفصل الصافي عن الضريبة في عروض الأسعار والفواتير.",
    tr: "Fiyatlara KDV dahildir. Bu oran tekliflerde ve faturalarda net tutarı ve KDV'yi ayırır.",
  },
  vatBad: { de: "Bitte eine Zahl wie 19 oder 7 eingeben.", en: "Enter a number such as 19 or 7.", ar: "أدخل رقماً مثل 19 أو 7.", tr: "19 veya 7 gibi bir sayı girin." },
  zones: { de: "Servicegebiete", en: "Service areas", ar: "مناطق الخدمة", tr: "Hizmet bölgeleri" },
  zonesSub: { de: "Die Gebiete, in denen Kunden buchen können. Sie werden auf der Seite „Servicegebiete“ gezeichnet.", en: "The areas customers can book in. They are drawn on the Service zones page.", ar: "المناطق التي يمكن للزبائن الحجز فيها، وتُرسم في صفحة «مناطق الخدمة».", tr: "Müşterilerin rezervasyon yapabileceği bölgeler. Hizmet bölgeleri sayfasında çizilir." },
  editZones: { de: "Servicegebiete bearbeiten →", en: "Edit service zones →", ar: "تعديل مناطق الخدمة ←", tr: "Hizmet bölgelerini düzenle →" },
  add: { de: "Hinzufügen", en: "Add", ar: "إضافة", tr: "Ekle" },
  remove: { de: "Entfernen", en: "Remove", ar: "حذف", tr: "Kaldır" },
  onlyZones: { de: "Nur Adressen in unseren Servicegebieten", en: "Only addresses in our service zones", ar: "نقبل فقط العناوين داخل مناطق خدمتنا", tr: "Yalnızca hizmet bölgelerimizdeki adresler" },
  onlyZonesAlways: {
    de: "Immer aktiv: Liegt die Abhol- oder Zieladresse außerhalb aller Servicegebiete, kann der Kunde nicht weiterbuchen und es wird kein Auftrag angelegt.",
    en: "Always on: when the pickup or destination address lies outside every service zone, the customer cannot continue and no order is created.",
    ar: "مفعّل دائماً: إذا كان عنوان الاستلام أو عنوان الوجهة خارج كل مناطق الخدمة، فلن يتمكن الزبون من المتابعة ولن يُنشأ أي طلب.",
    tr: "Her zaman açık: Alış veya varış adresi tüm hizmet bölgelerinin dışındaysa müşteri devam edemez ve sipariş oluşturulmaz.",
  },
  teams: { de: "Teams", en: "Teams", ar: "الفرق", tr: "Ekipler" },
  teamPh: { de: "Teamname", en: "Team name", ar: "اسم الفريق", tr: "Ekip adı" },
  areaPh: { de: "Gebiet", en: "Area", ar: "المنطقة", tr: "Bölge" },
  colour: { de: "Farbe", en: "Colour", ar: "اللون", tr: "Renk" },
  openJobs: { de: "Offene Aufträge", en: "Open orders", ar: "طلبات مفتوحة", tr: "Açık siparişler" },
  capacityBad: {
    de: "Bitte eine Fahrzeugkapazität zwischen 0,1 und 99.999 m³ eingeben oder das Feld leer lassen.",
    en: "Enter a vehicle capacity between 0.1 and 99,999 m³ or leave the field empty.",
    ar: "أدخل سعة السيارة بين 0.1 و99,999 م³ أو اترك الحقل فارغًا.",
    tr: "Araç kapasitesini 0,1 ile 99.999 m³ arasında girin veya alanı boş bırakın.",
  },
  vehicles: { de: "Fahrzeuge", en: "Vehicles", ar: "السيارات", tr: "Araçlar" },
  vehPh: { de: "Fahrzeugname", en: "Vehicle name", ar: "اسم السيارة", tr: "Araç adı" },
  platePh: { de: "Kennzeichen", en: "Plate", ar: "رقم اللوحة", tr: "Plaka" },
  deleteTeam: {
    de: "„{name}“ hat {n} offene Aufträge. Sie werden ohne Team weitergeführt. Löschen?",
    en: "“{name}” has {n} open orders. They will be left without a team. Delete?",
    ar: "لدى «{name}» طلبات مفتوحة ({n}) ستبقى بدون فريق. هل تريد الحذف؟",
    tr: "“{name}” ekibinin {n} açık siparişi var. Ekipsiz kalacaklar. Silinsin mi?",
  },
  saved: { de: "Gespeichert.", en: "Saved.", ar: "تم الحفظ.", tr: "Kaydedildi." },
  crewRoles: { de: "Rollen der Mitarbeiter", en: "Employee roles", ar: "أدوار الموظفين", tr: "Çalışan rolleri" },
  crewStatuses: { de: "Status der Mitarbeiter", en: "Employee statuses", ar: "حالات الموظفين", tr: "Çalışan durumları" },
  crewOptionsSub: {
    de: "Die Auswahl unter Mitarbeiter. Ein Eintrag, den noch jemand hat, lässt sich erst löschen, wenn die Person umgestellt ist.",
    en: "The choices on the Employees page. An option someone still has can be deleted once they are moved to another.",
    ar: "الخيارات التي تظهر في صفحة الموظفين. لا يُحذف خيار يستخدمه موظف قبل نقله إلى خيار آخر.",
    tr: "Çalışanlar sayfasındaki seçenekler. Hâlâ birine atanmış bir seçenek, o kişi taşındıktan sonra silinebilir.",
  },
  rolePh: { de: "Neue Rolle", en: "New role", ar: "دور جديد", tr: "Yeni rol" },
  statusPh: { de: "Neuer Status", en: "New status", ar: "حالة جديدة", tr: "Yeni durum" },
  usedBy: { de: "Mitarbeiter mit diesem Eintrag", en: "Employees with this option", ar: "عدد الموظفين بهالخيار", tr: "Bu seçeneğe sahip çalışanlar" },
  optionInUse: {
    de: "{n} Mitarbeiter haben diesen Eintrag. Stellen Sie sie zuerst um.",
    en: "{n} employees have this option. Move them to another one first.",
    ar: "لدى {n} من الموظفين هذا الخيار. انقلهم إلى خيار آخر أولاً.",
    tr: "{n} çalışan bu seçeneğe sahip. Önce onları başka bir seçeneğe taşıyın.",
  },
  fleetFailed: { de: "Teams und Fahrzeuge konnten nicht geladen werden.", en: "Teams and vehicles could not be loaded.", ar: "تعذّر تحميل الفرق والسيارات.", tr: "Ekipler ve araçlar yüklenemedi." },
});


interface Vehicle {
  id: string;
  name: string;
  plate: string | null;
  capacityM3: number | null;
  isActive: boolean;
  sortOrder: number;
}

const CARD: CSSProperties = { background: "#ffffff", border: "1px solid #e3e5de", borderRadius: 10, padding: "22px 24px", display: "flex", flexDirection: "column", boxShadow: "0 12px 36px #202a2308" };
const H2: CSSProperties = { fontSize: 17, fontWeight: 600, letterSpacing: "var(--a-ls-h2)" };
const LABEL: CSSProperties = { display: "flex", flexDirection: "column", gap: 5, fontSize: 11.5, color: "#686c65" };
const INPUT: CSSProperties = { width: "100%", height: 41, padding: "0 12px", border: "1px solid #cfd3cb", borderRadius: 6, background: "#ffffff", fontSize: 13, color: "#252b28" };
const DASHED: CSSProperties = { ...INPUT, border: "1px dashed #c4c7bf", background: "#fafaf7" };
const X_BTN: CSSProperties = { width: 32, height: 32, display: "grid", placeItems: "center", border: 0, borderRadius: 5, background: "transparent", color: "#686c65", padding: 0, flex: "none" };

const COMPANY_FIELDS: { key: string; label: keyof typeof TEXT; ph?: string; ltr?: boolean; type?: string }[] = [
  { key: "company.name", label: "companyName" },
  { key: "company.email", label: "email", ph: "hello@company.de", ltr: true, type: "email" },
  { key: "company.phone", label: "phone", ph: "+49 …", ltr: true },
  { key: "company.whatsapp", label: "whatsapp", ph: "+49 151 …", ltr: true },
  { key: "company.address", label: "address" },
  { key: "company.legalForm", label: "legalForm", ph: "GmbH", ltr: true },
  { key: "company.register", label: "register", ph: "Amtsgericht Köln, HRB 12345", ltr: true },
  { key: "company.managingDirector", label: "managingDirector", ph: "Vorname Nachname" },
  { key: "company.vatId", label: "vatId", ph: "DE123456789", ltr: true },
  { key: "company.taxNumber", label: "taxNumber", ph: "214/5678/1234", ltr: true },
  { key: "company.iban", label: "iban", ph: "DE89 3704 0044 0532 0130 00", ltr: true },
  { key: "company.bic", label: "bic", ph: "COBADEFFXXX", ltr: true },
  { key: "company.bank", label: "bank", ph: "Commerzbank" },
  { key: "company.paymentTermDays", label: "paymentTerm", ph: "14", ltr: true },
  { key: "company.confirmWithinHours", label: "confirmHours", ph: "48", ltr: true },
  { key: "company.cancellationFreeHours", label: "cancelHours", ph: "48", ltr: true },
  { key: "company.cancellationFee", label: "cancelFee", ph: "50.00", ltr: true },
  { key: "company.dunning2Days", label: "dun2Days", ph: "14", ltr: true },
  { key: "company.dunning2Fee", label: "dun2Fee", ph: "0.00", ltr: true },
  { key: "company.dunning3Days", label: "dun3Days", ph: "14", ltr: true },
  { key: "company.dunning3Fee", label: "dun3Fee", ph: "0.00", ltr: true },
];

/** The footer's social icons (stored as `contact.<name>`, public through the theme). */
const SOCIAL_FIELDS = [
  { key: "contact.instagram", label: "Instagram", ph: "https://instagram.com/…" },
  { key: "contact.facebook", label: "Facebook", ph: "https://facebook.com/…" },
  { key: "contact.tiktok", label: "TikTok", ph: "https://tiktok.com/@…" },
  { key: "contact.twitter", label: "X (Twitter)", ph: "https://x.com/…" },
] as const;

export default function SettingsPage() {
  return (
    <AdminShell view="settings">
      <Settings />
    </AdminShell>
  );
}

function Settings() {
  const { locale } = useI18n();
  const tx = useText(TEXT);
  const kx = useText(KIT_TEXT);
  const toast = useToast();
  const { sdk } = useApi();
  const settings = useSiteSettingsDrafts();
  const pricing = useDrafts("pricing");
  const [openMedia, mediaDialog] = useMediaDialog();

  const rates = useQuery({
    queryKey: ["admin", "pricing", "rates"],
    queryFn: () => sdk.http.get<{ rates: { key: string; value: string }[] }>("/api/pricing"),
  });
  const liveVat = rates.data?.rates.find((row) => row.key === "vat_percent")?.value ?? "";
  // "19.00" on the rate card reads as "19", as the prototype shows it.
  const vat = pricing.edited("vat_percent") ? String(pricing.value("vat_percent", liveVat)) : liveVat === "" ? "" : String(Number(liveVat));

  const saveSetting = (key: string, value: string) => settings.save([{ key, value }]).catch((error) => toast(errorText(error, kx("saveFailed"))));

  const zones = useQuery({
    queryKey: ["admin", "settings", "zone-names"],
    queryFn: () => sdk.http.get<{ areas: { name: string }[] }>("/api/zones/regions"),
  });
  const zoneNames = [...new Set((zones.data?.areas ?? []).map((area) => area.name))];

  return (
    <section style={{ display: "flex", flexDirection: "column", gap: 18 }}>
      <div className="a-page-head" style={{ display: "block" }}>
        <h1 style={{ lineHeight: 1.2 }}>{tx("title")}</h1>
        <p>{tx("sub")}</p>
      </div>
      {settings.error ? <p role="alert" className="a-note is-error">{kx("loadFailed")}</p> : null}

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(min(100%,400px),1fr))", gap: 16, alignItems: "start" }}>
        <div style={{ ...CARD, gap: 18 }}>
          <h2 style={H2}>{tx("logo")}</h2>
          <LogoRow settingKey="brand.logo" title={tx("logoFull")} sub={tx("logoFullSub")} settings={settings} openMedia={openMedia} />
          <LogoRow settingKey="brand.mark" title={tx("logoMark")} sub={tx("logoMarkSub")} settings={settings} openMedia={openMedia} fill="#fafaf7" empty={tx("none")} />
          <small style={{ fontSize: 11, color: "#686c65" }}>{tx("imgHint")}</small>
        </div>

        <div style={{ ...CARD, gap: 14 }}>
          <h2 style={H2}>{tx("company")}</h2>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(180px,1fr))", gap: 12 }}>
            {COMPANY_FIELDS.map((field) => (
              <label key={field.key} style={LABEL}>
                {tx(field.label)}
                <DraftInput
                  value={settings.value(field.key)}
                  edited={settings.edited(field.key)}
                  dir={field.ltr ? "ltr" : undefined}
                  type={field.type}
                  placeholder={field.ph}
                  onCommit={(value) => saveSetting(field.key, value)}
                />
              </label>
            ))}
          </div>
          <small style={{ fontSize: 11.5, color: "#686c65" }}>{tx("invoiceHint")}</small>
          <small style={{ fontSize: 11.5, color: "#686c65" }}>{tx("dunHint")}</small>
          <small style={{ fontSize: 11.5, color: "#686c65" }}>{tx("cancelHint")}</small>
          <small style={{ fontSize: 11.5, color: "#686c65" }}>{tx("confirmHint")}</small>
        </div>

        <div style={{ ...CARD, gap: 12 }}>
          <h2 style={H2}>{tx("social")}</h2>
          <small style={{ fontSize: 11.5, color: "#686c65", marginTop: -6 }}>{tx("socialSub")}</small>
          {SOCIAL_FIELDS.map((field) => (
            <label key={field.key} style={LABEL}>
              {field.label}
              <DraftInput
                value={settings.value(field.key)}
                edited={settings.edited(field.key)}
                dir="ltr"
                type="url"
                placeholder={field.ph}
                onCommit={(value) => saveSetting(field.key, value.trim())}
              />
            </label>
          ))}
        </div>

        <div style={{ ...CARD, gap: 12 }}>
          <h2 style={H2}>{tx("invoiceTexts")}</h2>
          <small style={{ fontSize: 11.5, color: "#686c65", marginTop: -6 }}>{tx("invoiceTextsSub")}</small>
          {(["invoicePaymentText", "invoiceClosingText"] as const).map((name) => (
            <label key={name} style={LABEL}>
              {tx(name)}
              <DraftText value={settings.value(`company.${name}`)} edited={settings.edited(`company.${name}`)} onCommit={(value) => saveSetting(`company.${name}`, value)} />
            </label>
          ))}
        </div>

        <div style={{ ...CARD, gap: 12 }}>
          <h2 style={H2}>{tx("tax")}</h2>
          <VatField
            label={tx("vat")}
            value={vat}
            edited={pricing.edited("vat_percent")}
            onCommit={async (next) => {
              if (!/^\d+(\.\d{1,2})?$/.test(next) || Number(next) > 100) throw new Error(tx("vatBad"));
              if (liveVat !== "" && Number(next) === Number(liveVat)) return pricing.revert("vat_percent");
              return pricing.set("vat_percent", next);
            }}
          />
          <p style={{ fontSize: 12, color: "#686c65" }}>{tx("vatHint")}</p>
        </div>

        <div style={{ ...CARD, gap: 14 }}>
          <div style={{ display: "flex", flexDirection: "column", gap: 3 }}>
            <h2 style={H2}>{tx("zones")}</h2>
            <p style={{ fontSize: 12.5, color: "#686c65" }}>{tx("zonesSub")}</p>
          </div>
          {/* The zones themselves, drawn on the Service zones page: one list, the
              one the planner checks addresses against and shows customers. */}
          <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
            {zoneNames.map((area) => (
              <span key={area} style={{ display: "inline-flex", alignItems: "center", paddingBlock: 5, paddingInline: 10, border: "1px solid #e3e5de", borderRadius: 6, background: "#ffffff", fontSize: 12.5, fontWeight: 550 }}>
                {area}
              </span>
            ))}
          </div>
          <Link href={`/${locale}${ADMIN_PATHS.zones}`} style={{ alignSelf: "flex-start", color: "#d71635", fontSize: 12.5, fontWeight: 600 }}>
            {tx("editZones")}
          </Link>
          {/* No longer a switch: addresses outside every service zone are always refused. */}
          <p style={{ padding: "12px 14px", border: "1px solid #e3e5de", borderRadius: 8, background: "#fafaf7", color: "#252b28" }}>
            <b style={{ display: "block", fontSize: 12.5, fontWeight: 600 }}>{tx("onlyZones")}</b>
            <small style={{ fontSize: 11.5, color: "#686c65" }}>{tx("onlyZonesAlways")}</small>
          </p>
        </div>

        <TeamsEditor />
        <CrewOptionsEditor kind="role" />
        <CrewOptionsEditor kind="status" />
        <Vehicles />
      </div>
      {mediaDialog}
    </section>
  );
}

function LogoRow({
  settingKey,
  title,
  sub,
  settings,
  openMedia,
  fill = "#ffffff",
  empty,
}: {
  settingKey: string;
  title: string;
  sub: string;
  settings: ReturnType<typeof useSiteSettingsDrafts>;
  openMedia: ReturnType<typeof useMediaDialog>[0];
  fill?: string;
  empty?: string;
}) {
  const kx = useText(KIT_TEXT);
  const toast = useToast();
  const src = settings.value(settingKey);
  const edited = settings.edited(settingKey);
  const original = settings.original(settingKey);
  const restorable = !edited && original !== undefined && original !== src;
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 14, flexWrap: "wrap" }}>
      <span style={{ width: 132, height: 64, border: `1px solid ${edited ? "#ffcb08" : "#e3e5de"}`, borderRadius: 8, background: fill, display: "grid", placeItems: "center", padding: 10, flex: "none", overflow: "hidden" }}>
        {src ? <img src={src} alt="" style={{ width: 110, height: 42, objectFit: "contain", display: "block" }} /> : <small style={{ fontSize: 11.5, color: "#686c65" }}>{empty}</small>}
      </span>
      <div style={{ flex: "1 1 140px", minWidth: 0 }}>
        <b style={{ display: "block", fontSize: 13.5, fontWeight: 600 }}>{title}</b>
        <small style={{ fontSize: 12, color: "#686c65" }}>{sub}</small>
      </div>
      <div style={{ display: "flex", gap: 6 }}>
        <button
          type="button"
          className={kit.soft}
          onClick={() => openMedia({ kind: "image", current: src, onApply: (url) => settings.save([{ key: settingKey, value: url }]) })}
          style={{ display: "inline-flex", alignItems: "center", gap: 7, minHeight: 38, padding: "0 13px", border: "1px solid #d71635", borderRadius: 6, background: "#ffffff", color: "#252b28", fontSize: 12, fontWeight: 550 }}
        >
          <UploadIcon />
          {kx("upload")}
        </button>
        {edited || restorable ? (
          <button
            type="button"
            className={kit.soft}
            onClick={() => (edited ? settings.revert(settingKey) : settings.save([{ key: settingKey, value: original! }])).catch((error) => toast(errorText(error, kx("saveFailed"))))}
            style={{ minHeight: 38, padding: "0 10px", border: 0, borderRadius: 6, background: "transparent", color: "#686c65", fontSize: 12, fontWeight: 550 }}
          >
            {edited ? kx("reset") : kx("useOriginal")}
          </button>
        ) : null}
      </div>
    </div>
  );
}

/** A drafted field: shows the draft or the live value, yellow once changed, stored on blur. */
/** A longer text that is drafted on blur, like DraftInput; German, so always left to right. */
function DraftText({ value, edited, onCommit }: { value: string; edited: boolean; onCommit: (value: string) => Promise<unknown> | void }) {
  const [typing, setTyping] = useState<string | null>(null);
  return (
    <textarea
      dir="ltr"
      lang="de"
      rows={3}
      value={typing ?? value}
      onChange={(event) => setTyping(event.target.value)}
      onBlur={async () => {
        if (typing !== null && typing.trim() !== value) await onCommit(typing.trim());
        setTyping((current) => (current === typing ? null : current));
      }}
      style={{ ...INPUT, height: "auto", minHeight: 74, padding: "9px 12px", lineHeight: 1.5, resize: "vertical", borderColor: edited ? "#ffcb08" : "#cfd3cb" }}
    />
  );
}

function DraftInput({
  value,
  edited,
  onCommit,
  dir,
  type,
  placeholder,
}: {
  value: string;
  edited: boolean;
  onCommit: (value: string) => Promise<unknown> | void;
  dir?: "ltr" | undefined;
  type?: string | undefined;
  placeholder?: string | undefined;
}) {
  const [typing, setTyping] = useState<string | null>(null);
  return (
    <input
      dir={dir}
      type={type ?? "text"}
      value={typing ?? value}
      placeholder={placeholder}
      onChange={(event) => setTyping(event.target.value)}
      onBlur={async () => {
        if (typing !== null && typing.trim() !== value) await onCommit(typing.trim());
        setTyping((current) => (current === typing ? null : current));
      }}
      style={{ ...INPUT, borderColor: edited ? "#ffcb08" : "#cfd3cb" }}
    />
  );
}

function VatField({ label, value, edited, onCommit }: { label: string; value: string; edited: boolean; onCommit: (next: string) => Promise<void> }) {
  const toast = useToast();
  const [typing, setTyping] = useState<string | null>(null);
  const shown = typing ?? value;
  const invalid = !/^\d+([.,]\d{1,2})?$/.test(shown.trim()) || Number(shown.replace(",", ".")) > 100;
  return (
    <label style={{ display: "flex", flexDirection: "column", gap: 6, fontSize: 12, fontWeight: 600, maxWidth: 220 }}>
      {label}
      <span style={{ display: "flex", alignItems: "center", height: 41, border: `1px solid ${invalid ? "#d71635" : edited ? "#ffcb08" : "#cfd3cb"}`, borderRadius: 6, background: invalid ? "#fff6f6" : "#ffffff", overflow: "hidden", direction: "ltr" }}>
        <input
          value={shown}
          inputMode="decimal"
          aria-invalid={invalid}
          onChange={(event) => setTyping(event.target.value)}
          onBlur={async () => {
            if (typing === null) return;
            const next = typing.trim().replace(",", ".");
            try {
              if (next !== value) await onCommit(next);
              setTyping((current) => (current === typing ? null : current));
            } catch (error) {
              toast(errorText(error, error instanceof Error ? error.message : String(error)));
            }
          }}
          style={{ flex: 1, minWidth: 0, height: "100%", border: 0, padding: "0 12px", background: "transparent", fontSize: 14, fontWeight: 600, boxShadow: "none" }}
        />
        <span style={{ height: "100%", display: "flex", alignItems: "center", padding: "0 12px", borderLeft: "1px solid #e3e5de", background: "#fafaf7", color: "#686c65", fontSize: 13 }}>%</span>
      </span>
    </label>
  );
}

/** The dashed "new …" input with its "+ Add" button. */
// ── Teams and vehicles: saved at once ─────────────────────────────────

function Vehicles() {
  const tx = useText(TEXT);
  const toast = useToast();
  const fleet = useFleet<Vehicle>("vehicles");
  const [m3, setM3] = useState("");
  const capacity = (value: string) => {
    const raw = value.trim().replace(",", ".");
    if (!raw) return null;
    const number = Number(raw);
    if (!/^(?:\d+(?:\.\d+)?|\.\d+)$/.test(raw) || number < 0.1 || number > 99_999) {
      toast(tx("capacityBad"));
      return undefined;
    }
    return number;
  };
  return (
    <div style={{ ...CARD, gap: 12 }}>
      <h2 style={H2}>{tx("vehicles")}</h2>
      {fleet.error ? <p role="alert" className="a-note is-error">{tx("fleetFailed")}</p> : null}
      {fleet.rows.map((vehicle) => (
        <div key={vehicle.id} style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <LiveInput value={vehicle.name} ariaLabel={tx("vehPh")} onSave={(name) => name && void fleet.update(vehicle.id, { name })} style={{ flex: 1, minWidth: 0 }} />
          <LiveInput
            value={vehicle.plate ?? ""}
            ariaLabel={tx("platePh")}
            placeholder={tx("platePh")}
            dir="ltr"
            onSave={(plate) => void fleet.update(vehicle.id, { plate: plate || null })}
            style={{ flex: "0 1 110px", minWidth: 0, fontFamily: "ui-monospace,Menlo,monospace", fontSize: 12 }}
          />
          <span style={{ display: "flex", alignItems: "center", width: 96, height: 41, border: "1px solid #cfd3cb", borderRadius: 6, background: "#ffffff", overflow: "hidden", flex: "none", direction: "ltr" }}>
            <LiveInput
              value={vehicle.capacityM3 === null ? "" : String(vehicle.capacityM3)}
              ariaLabel="m³"
              inputMode="decimal"
              onSave={(value) => {
                const capacityM3 = capacity(value);
                if (capacityM3 !== undefined) void fleet.update(vehicle.id, { capacityM3 });
              }}
              style={{ flex: 1, minWidth: 0, height: "100%", border: 0, padding: "0 8px", background: "transparent", fontWeight: 600, boxShadow: "none" }}
            />
            <span style={{ padding: "0 8px", fontSize: 11.5, color: "#686c65" }}>m³</span>
          </span>
          <button type="button" aria-label={`${tx("remove")} ${vehicle.name}`} className={kit.rowX} onClick={() => void fleet.remove(vehicle.id)} style={X_BTN}>
            <X />
          </button>
        </div>
      ))}
      <AddRow
        placeholder={tx("vehPh")}
        label={tx("add")}
        extra={<input value={m3} onChange={(event) => setM3(event.target.value)} inputMode="decimal" placeholder="m³" aria-label="m³" style={{ ...DASHED, width: 72, padding: "0 10px", direction: "ltr" }} />}
        onAdd={(name) => {
          const capacityM3 = capacity(m3);
          if (capacityM3 === undefined) return false;
          void fleet.create({ name, capacityM3 });
          setM3("");
          return true;
        }}
      />
    </div>
  );
}

// ── Employee roles and statuses: saved at once ────────────────────────

