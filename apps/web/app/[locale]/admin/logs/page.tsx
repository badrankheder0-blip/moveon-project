"use client";

import { AUDIT_KINDS, auditKindOf, type AuditKind } from "@mon/core";
import { useInfiniteQuery, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";

import { AdminShell } from "@/app/components/admin/AdminShell";
import { DateRangePicker, type DayRange } from "@/app/components/admin/DateRange";
import { ExportButton } from "@/app/components/admin/ExportButton";
import { STATUS_TEXT, dateTag, money } from "@/lib/admin/format";
import { ADMIN_PATHS } from "@/lib/admin/nav";
import { defineText, useText, type TextFn } from "@/lib/admin/text";
import { useApi } from "@/lib/api";
import { useRealtimeEvent } from "@/lib/useRealtime";
import { useI18n } from "@/lib/i18n/provider";

/**
 * The audit log: every important change made in the back office, newest
 * first, as a timeline — one dot and one sentence per action ("Ehab changed
 * the price of order UP-2026-000001 from €450.00 to €520.00 · 22 Nov, 18:40").
 * A row opens to the full details: every changed field with its old and new
 * value, who did it, and a link to what was changed.
 *
 * Only the owner opens it: the page and its API both need `audit.read`, which
 * no other role holds. Read-only on purpose — the API has no route that edits
 * or removes an entry, and the database refuses it too. Page views and clicks
 * are not logged; changes and exports are, written by the server at the
 * moment they happen.
 */

interface AuditItem {
  id: string;
  createdAt: string;
  action: string;
  entityType: string;
  entityId: string | null;
  entityLabel: string | null;
  changes: unknown;
  actorId: string | null;
  actorEmail: string | null;
  actorIsSystem: boolean;
  actorName: string | null;
  ipAddress: string | null;
  requestId: string | null;
}

interface AuditPage {
  items: AuditItem[];
  nextCursor?: string;
}

interface AuditFacets {
  actions: string[];
  actors: Array<{ id: string; email: string; fullName: string }>;
}

const TEXT = defineText({
  title: { de: "Protokoll", en: "Audit log", ar: "سجل العمليات", tr: "İşlem kaydı" },
  lead: {
    de: "Jede wichtige Änderung im Backoffice – wer, was und wann. Einträge können nicht bearbeitet oder gelöscht werden. Seitenaufrufe und Klicks werden nicht protokolliert.",
    en: "Every important change in the back office — who did what, and when. Entries cannot be edited or deleted. Page views and clicks are not logged.",
    ar: "كل تغيير مهم في لوحة الإدارة: من قام به، وماذا فعل، ومتى. لا يمكن تعديل السجلات أو حذفها. لا نسجّل فتح الصفحات ولا النقرات العادية.",
    tr: "Yönetim panelindeki her önemli değişiklik: kim, ne zaman, ne yaptı. Kayıtlar düzenlenemez veya silinemez. Sayfa görüntülemeleri ve tıklamalar kaydedilmez.",
  },
  allKinds: { de: "Alle Aktionen", en: "All actions", ar: "كل العمليات", tr: "Tüm işlemler" },
  allActors: { de: "Alle Benutzer", en: "All users", ar: "كل المستخدمين", tr: "Tüm kullanıcılar" },
  kind_create: { de: "Erstellt", en: "Created", ar: "إنشاء", tr: "Oluşturma" },
  kind_update: { de: "Geändert", en: "Updated", ar: "تعديل", tr: "Değişiklik" },
  kind_delete: { de: "Gelöscht", en: "Deleted", ar: "حذف", tr: "Silme" },
  kind_payment: { de: "Zahlung", en: "Payment", ar: "دفعة", tr: "Ödeme" },
  kind_export: { de: "Export", en: "Export", ar: "تصدير", tr: "Dışa aktarma" },
  kind_approval: { de: "Freigabe", en: "Approval", ar: "موافقة", tr: "Onay" },
  kind_import: { de: "Import", en: "Import", ar: "استيراد", tr: "İçe aktarma" },
  search: { de: "Suchen: Auftrag, Rechnung, E-Mail …", en: "Search: order, invoice, email …", ar: "ابحث: رقم الطلب، الفاتورة، البريد…", tr: "Ara: sipariş, fatura, e-posta …" },
  clear: { de: "Filter zurücksetzen", en: "Clear filters", ar: "مسح الفلاتر", tr: "Filtreleri temizle" },
  empty: { de: "Keine Einträge für diese Filter.", en: "No entries for these filters.", ar: "لا توجد سجلات تطابق هذه الفلاتر.", tr: "Bu filtrelere uyan kayıt yok." },
  loadFailed: { de: "Das Protokoll konnte nicht geladen werden.", en: "The log could not be loaded.", ar: "تعذّر تحميل السجل.", tr: "Kayıt yüklenemedi." },
  more: { de: "Weitere laden", en: "Load more", ar: "عرض المزيد", tr: "Daha fazla yükle" },
  shown: { de: "{n} Einträge", en: "{n} entries", ar: "عدد السجلات: {n}", tr: "{n} kayıt" },
  system: { de: "System", en: "System", ar: "النظام", tr: "Sistem" },
  someone: { de: "Unbekannt", en: "Someone", ar: "مستخدم غير معروف", tr: "Bilinmeyen kullanıcı" },
  details: { de: "Details", en: "Details", ar: "التفاصيل", tr: "Ayrıntılar" },
  field: { de: "Feld", en: "Field", ar: "الحقل", tr: "Alan" },
  before: { de: "Vorher", en: "Before", ar: "قبل", tr: "Önce" },
  after: { de: "Nachher", en: "After", ar: "بعد", tr: "Sonra" },
  value: { de: "Wert", en: "Value", ar: "القيمة", tr: "Değer" },
  noChanges: { de: "Zu diesem Eintrag wurden keine Werte gespeichert.", en: "No values were recorded for this entry.", ar: "لم تُحفظ قيم لهذا السجل.", tr: "Bu kayıt için değer kaydedilmedi." },
  who: { de: "Benutzer", en: "User", ar: "المستخدم", tr: "Kullanıcı" },
  when: { de: "Zeitpunkt", en: "Time", ar: "الوقت", tr: "Zaman" },
  what: { de: "Betroffen", en: "Affected item", ar: "العنصر المتأثر", tr: "Etkilenen öğe" },
  type: { de: "Aktionstyp", en: "Action type", ar: "نوع العملية", tr: "İşlem türü" },
  key: { de: "Schlüssel", en: "Key", ar: "المفتاح التقني", tr: "Anahtar" },
  ip: { de: "IP-Adresse", en: "IP address", ar: "عنوان IP", tr: "IP adresi" },
  open: { de: "Öffnen", en: "Open", ar: "فتح", tr: "Aç" },
  empty_value: { de: "leer", en: "empty", ar: "فارغ", tr: "boş" },
  yes: { de: "ja", en: "yes", ar: "نعم", tr: "evet" },
  no: { de: "nein", en: "no", ar: "لا", tr: "hayır" },

  // Things, as a sentence names them.
  e_order: { de: "Auftrag {x}", en: "order {x}", ar: "الطلب {x}", tr: "{x} siparişi" },
  e_invoice: { de: "Rechnung {x}", en: "invoice {x}", ar: "الفاتورة {x}", tr: "{x} faturası" },
  e_user: { de: "Konto {x}", en: "account {x}", ar: "الحساب {x}", tr: "{x} hesabı" },
  e_customer: { de: "Kunde {x}", en: "customer {x}", ar: "الزبون {x}", tr: "{x} müşterisi" },
  e_sales_quote: { de: "Angebot {x}", en: "quote {x}", ar: "عرض السعر {x}", tr: "{x} teklifi" },
  e_service_zone: { de: "Servicegebiet {x}", en: "service area {x}", ar: "منطقة الخدمة {x}", tr: "{x} hizmet bölgesi" },
  e_day: { de: "Tag {x}", en: "day {x}", ar: "يوم {x}", tr: "{x} günü" },
  e_approval: { de: "Freigabe {x}", en: "approval request {x}", ar: "طلب الموافقة {x}", tr: "{x} onay talebi" },
  e_message_template: { de: "Kundennachricht „{x}“", en: "customer message \"{x}\"", ar: "رسالة الزبون «{x}»", tr: "\"{x}\" müşteri mesajı" },
  e_message_category: { de: "Nachrichtenkategorie „{x}“", en: "message category \"{x}\"", ar: "تصنيف الرسائل «{x}»", tr: "\"{x}\" mesaj kategorisi" },
  e_site_setting: { de: "Einstellung {x}", en: "setting {x}", ar: "الإعداد {x}", tr: "{x} ayarı" },
  e_content_block: { de: "Website-Text {x}", en: "website text {x}", ar: "نص الموقع {x}", tr: "{x} site metni" },
  e_config: { de: "Konfiguration {x}", en: "configuration {x}", ar: "الإعدادات {x}", tr: "{x} yapılandırması" },
  e_upload: { de: "Datei {x}", en: "file {x}", ar: "الملف {x}", tr: "{x} dosyası" },
  e_discount_code: { de: "Rabattcode {x}", en: "discount code {x}", ar: "رمز الخصم {x}", tr: "{x} indirim kodu" },
  e_faq_entry: { de: "FAQ-Eintrag {x}", en: "FAQ entry {x}", ar: "سؤال الأسئلة الشائعة {x}", tr: "{x} SSS kaydı" },
  e_employee: { de: "Mitarbeiter {x}", en: "employee {x}", ar: "الموظف {x}", tr: "{x} çalışanı" },
  e_team: { de: "Team {x}", en: "team {x}", ar: "الفريق {x}", tr: "{x} ekibi" },
  e_vehicle: { de: "Fahrzeug {x}", en: "vehicle {x}", ar: "المركبة {x}", tr: "{x} aracı" },
  e_job: { de: "Stelle {x}", en: "job posting {x}", ar: "الوظيفة {x}", tr: "{x} iş ilanı" },
  e_job_application: { de: "Bewerbung {x}", en: "application {x}", ar: "طلب التوظيف {x}", tr: "{x} başvurusu" },
  e_damage_claim: { de: "Schadensmeldung {x}", en: "damage claim {x}", ar: "بلاغ الضرر {x}", tr: "{x} hasar bildirimi" },
  e_insurance_application: { de: "Versicherungsantrag {x}", en: "insurance application {x}", ar: "طلب التأمين {x}", tr: "{x} sigorta başvurusu" },
  e_notification: { de: "Benachrichtigung {x}", en: "notification {x}", ar: "الإشعار {x}", tr: "{x} bildirimi" },
  e_invoice_list: { de: "Rechnungsliste {x}", en: "invoice list {x}", ar: "قائمة الفواتير {x}", tr: "{x} fatura listesi" },
  e_crew_option: { de: "Team-Option {x}", en: "crew option {x}", ar: "خيار الفريق {x}", tr: "{x} ekip seçeneği" },
  e_catalog_set: { de: "Katalog-Set {x}", en: "catalogue set {x}", ar: "مجموعة الكتالوج {x}", tr: "{x} katalog seti" },
  e_catalog_item: { de: "Katalogeintrag {x}", en: "catalogue item {x}", ar: "عنصر الكتالوج {x}", tr: "{x} katalog öğesi" },
  e_catalog_category: { de: "Katalogkategorie {x}", en: "catalogue category {x}", ar: "فئة الكتالوج {x}", tr: "{x} katalog kategorisi" },
  e_service: { de: "Leistung {x}", en: "service {x}", ar: "الخدمة {x}", tr: "{x} hizmeti" },
  e_review: { de: "Bewertung {x}", en: "review {x}", ar: "التقييم {x}", tr: "{x} değerlendirmesi" },
  e_price_setting: { de: "Preiseinstellung {x}", en: "price setting {x}", ar: "إعداد السعر {x}", tr: "{x} fiyat ayarı" },
  e_price_item: { de: "Preisposition {x}", en: "price item {x}", ar: "بند السعر {x}", tr: "{x} fiyat kalemi" },
  e_complaint: { de: "Reklamation {x}", en: "complaint {x}", ar: "الشكوى {x}", tr: "{x} şikâyeti" },
  e_chat_thread: { de: "Chat {x}", en: "chat {x}", ar: "المحادثة {x}", tr: "{x} sohbeti" },
  e_mail: { de: "E-Mail {x}", en: "email {x}", ar: "البريد {x}", tr: "{x} e-postası" },
  e_lead: { de: "Anfrage {x}", en: "enquiry {x}", ar: "الاستفسار {x}", tr: "{x} talebi" },
  e_export: { de: "Export {x}", en: "export {x}", ar: "التصدير {x}", tr: "{x} dışa aktarımı" },
  e_generic: { de: "{type} {x}", en: "{type} {x}", ar: "{type} {x}", tr: "{type} {x}" },

  // Sentences.
  s_photoUploaded: { de: "{who} hat ein Foto hochgeladen ({file})", en: "{who} uploaded a photo ({file})", ar: "رفع {who} صورة ({file})", tr: "{who} bir fotoğraf yükledi ({file})" },
  s_videoUploaded: { de: "{who} hat ein Video hochgeladen ({file})", en: "{who} uploaded a video ({file})", ar: "رفع {who} فيديو ({file})", tr: "{who} bir video yükledi ({file})" },
  s_created: { de: "{who} hat {what} angelegt", en: "{who} created {what}", ar: "أنشأ {who} {what}", tr: "{who}, {what} oluşturdu" },
  s_updated: { de: "{who} hat {what} geändert", en: "{who} changed {what}", ar: "عدّل {who} {what}", tr: "{who}, {what} üzerinde değişiklik yaptı" },
  s_deleted: { de: "{who} hat {what} gelöscht", en: "{who} deleted {what}", ar: "حذف {who} {what}", tr: "{who}, {what} sildi" },
  s_price: {
    de: "{who} hat den Preis von {what} von {from} auf {to} geändert",
    en: "{who} changed the price of {what} from {from} to {to}",
    ar: "غيّر {who} سعر {what} من {from} إلى {to}",
    tr: "{who}, {what} fiyatını {from} yerine {to} yaptı",
  },
  s_team: {
    de: "{who} hat {what} von {from} an {to} gegeben",
    en: "{who} moved {what} from {from} to {to}",
    ar: "نقل {who} {what} من {from} إلى {to}",
    tr: "{who}, {what} siparişini {from} ekibinden {to} ekibine aktardı",
  },
  s_teamSet: { de: "{who} hat {what} {to} zugewiesen", en: "{who} assigned {what} to {to}", ar: "أسند {who} {what} إلى {to}", tr: "{who}, {what} siparişini {to} ekibine atadı" },
  s_teamCleared: { de: "{who} hat das Team von {what} entfernt", en: "{who} removed the team from {what}", ar: "أزال {who} الفريق من {what}", tr: "{who}, {what} siparişinden ekibi kaldırdı" },
  s_status: {
    de: "{who} hat den Status von {what} von „{from}“ auf „{to}“ geändert",
    en: "{who} changed the status of {what} from “{from}” to “{to}”",
    ar: "غيّر {who} حالة {what} من «{from}» إلى «{to}»",
    tr: "{who}, {what} durumunu “{from}” yerine “{to}” yaptı",
  },
  s_orderCreated: { de: "{who} hat {what} angelegt", en: "{who} created {what}", ar: "أنشأ {who} {what}", tr: "{who}, {what} oluşturdu" },
  s_orderRouted: { de: " · automatisch an {team}", en: " · routed to {team}", ar: " · أُسند تلقائياً إلى {team}", tr: " · otomatik olarak {team} ekibine" },
  s_invoiceCreated: { de: "{who} hat {what} über {amount} ausgestellt", en: "{who} issued {what} for {amount}", ar: "أصدر {who} {what} بقيمة {amount}", tr: "{who}, {amount} tutarında {what} kesti" },
  s_invoicePaid: { de: "{who} hat {what} als bezahlt markiert", en: "{who} marked {what} as paid", ar: "سجّل {who} {what} كمدفوعة", tr: "{who}, {what} ödendi olarak işaretledi" },
  s_invoiceUnpaid: { de: "{who} hat die Zahlung von {what} zurückgenommen", en: "{who} undid the payment of {what}", ar: "ألغى {who} تسجيل دفع {what}", tr: "{who}, {what} ödemesini geri aldı" },
  s_invoiceSent: { de: "{who} hat {what} als versendet markiert", en: "{who} marked {what} as sent", ar: "سجّل {who} {what} كمُرسلة", tr: "{who}, {what} gönderildi olarak işaretledi" },
  s_invoiceMailed: { de: "{who} hat {what} per E-Mail gesendet", en: "{who} emailed {what}", ar: "أرسل {who} {what} بالبريد الإلكتروني", tr: "{who}, {what} e-postayla gönderdi" },
  s_invoiceCancelled: { de: "{who} hat {what} storniert", en: "{who} cancelled {what}", ar: "ألغى {who} {what}", tr: "{who}, {what} iptal etti" },
  s_payment: { de: "{who} hat eine Zahlung von {amount} zu {what} erfasst", en: "{who} recorded a payment of {amount} on {what}", ar: "سجّل {who} دفعة بقيمة {amount} على {what}", tr: "{who}, {what} için {amount} tutarında ödeme kaydetti" },
  s_export: { de: "{who} hat {page} als {format} exportiert ({rows} Zeilen)", en: "{who} exported {page} as {format} ({rows} rows)", ar: "صدّر {who} {page} بصيغة {format} ({rows} صفاً)", tr: "{who}, {page} sayfasını {format} olarak dışa aktardı ({rows} satır)" },
  s_role: { de: "{who} hat die Rolle von {what} von {from} auf {to} geändert", en: "{who} changed the role of {what} from {from} to {to}", ar: "غيّر {who} دور {what} من {from} إلى {to}", tr: "{who}, {what} rolünü {from} yerine {to} yaptı" },
  s_pages: { de: "{who} hat die Seitenrechte von {what} geändert", en: "{who} changed the page permissions of {what}", ar: "غيّر {who} صلاحيات الصفحات لـ {what}", tr: "{who}, {what} sayfa izinlerini değiştirdi" },
  s_dayClosed: { de: "{who} hat {what} geschlossen", en: "{who} closed {what}", ar: "أغلق {who} {what}", tr: "{who}, {what} kapattı" },
  s_dayOpened: { de: "{who} hat {what} wieder geöffnet", en: "{who} reopened {what}", ar: "أعاد {who} فتح {what}", tr: "{who}, {what} yeniden açtı" },
  s_approvalRequested: { de: "{who} bittet um Freigabe: {kind}", en: "{who} asked for approval: {kind}", ar: "طلب {who} موافقة على: {kind}", tr: "{who} onay istedi: {kind}" },
  s_approvalApproved: { de: "{who} hat freigegeben: {kind}", en: "{who} approved: {kind}", ar: "وافق {who} على: {kind}", tr: "{who} onayladı: {kind}" },
  s_approvalRejected: { de: "{who} hat abgelehnt: {kind}", en: "{who} rejected: {kind}", ar: "رفض {who}: {kind}", tr: "{who} reddetti: {kind}" },
  s_approvalFailed: { de: "{who} hat freigegeben, aber es konnte nicht ausgeführt werden: {kind}", en: "{who} approved, but it could not be carried out: {kind}", ar: "وافق {who}، لكن تعذّر التنفيذ: {kind}", tr: "{who} onayladı ama uygulanamadı: {kind}" },
  s_more: { de: " (+{n} weitere Änderungen)", en: " (+{n} more changes)", ar: " (+{n} تغييرات أخرى)", tr: " (+{n} değişiklik daha)" },

  // What an approval was for.
  k_invoice_create: { de: "Rechnung ausstellen", en: "issue an invoice", ar: "إصدار فاتورة", tr: "fatura kesme" },
  k_invoice_status: { de: "Rechnung ändern", en: "change an invoice", ar: "تعديل فاتورة", tr: "fatura değişikliği" },
  k_payment_record: { de: "Zahlung erfassen", en: "record a payment", ar: "تسجيل دفعة", tr: "ödeme kaydı" },
  k_export_datev: { de: "DATEV-Export", en: "DATEV export", ar: "تصدير DATEV", tr: "DATEV dışa aktarımı" },
  k_export_document: { de: "PDF-Export", en: "PDF export", ar: "تصدير PDF", tr: "PDF dışa aktarma" },
  k_export_data: { de: "Export", en: "export", ar: "تصدير بيانات", tr: "dışa aktarma" },
  k_import_invoices: { de: "Rechnungsimport", en: "invoice import", ar: "استيراد فواتير", tr: "fatura içe aktarma" },
  s_import: {
    de: "{who} hat Rechnungen aus {file} importiert ({rows} Zeilen)",
    en: "{who} imported invoices from {file} ({rows} rows)",
    ar: "استورد {who} فواتير من الملف {file} ({rows} صفاً)",
    tr: "{who}, {file} dosyasından fatura içe aktardı ({rows} satır)",
  },
  exportTitle: { de: "Protokoll", en: "Audit log", ar: "سجل العمليات", tr: "İşlem kaydı" },

  // Pages an export came from.
  p_orders: { de: "Aufträge", en: "Orders", ar: "الطلبات", tr: "Siparişler" },
  p_invoices: { de: "Rechnungen", en: "Invoices", ar: "الفواتير", tr: "Faturalar" },
  p_reports: { de: "Berichte", en: "Reports", ar: "التقارير", tr: "Raporlar" },
  p_customers: { de: "Kunden", en: "Customers", ar: "الزبائن", tr: "Müşteriler" },
  p_quotes: { de: "Angebote", en: "Quotes", ar: "عروض الأسعار", tr: "Teklifler" },
  p_inbox: { de: "Website-Posteingang", en: "Website inbox", ar: "وارد الموقع", tr: "Web sitesi gelen kutusu" },
  p_claims: { de: "Schadensfälle", en: "Damage cases", ar: "حالات الأضرار", tr: "Hasar dosyaları" },
  p_reviews: { de: "Bewertungen", en: "Reviews", ar: "التقييمات", tr: "Değerlendirmeler" },
  p_staff: { de: "Mitarbeiter", en: "Employees", ar: "الموظفون", tr: "Çalışanlar" },
  p_users: { de: "Admin-Benutzer", en: "Admin users", ar: "مستخدمو لوحة الإدارة", tr: "Yönetici kullanıcılar" },
  p_discounts: { de: "Rabattcodes", en: "Discount codes", ar: "أكواد الخصم", tr: "İndirim kodları" },
  p_catalog: { de: "Katalog", en: "Catalogue", ar: "الكتالوج", tr: "Katalog" },
  p_jobs: { de: "Bewerbungen", en: "Job applications", ar: "طلبات التوظيف", tr: "İş başvuruları" },
  p_logs: { de: "Protokoll", en: "Audit log", ar: "سجل العمليات", tr: "İşlem kaydı" },

  // Field names in the details.
  f_price: { de: "Preis", en: "Price", ar: "السعر", tr: "Fiyat" },
  f_team: { de: "Team", en: "Team", ar: "الفريق", tr: "Ekip" },
  f_vehicle: { de: "Fahrzeug", en: "Vehicle", ar: "السيارة", tr: "Araç" },
  f_status: { de: "Status", en: "Status", ar: "الحالة", tr: "Durum" },
  f_internalNotes: { de: "Interne Notiz", en: "Internal note", ar: "ملاحظة داخلية", tr: "İç not" },
  f_role: { de: "Rolle", en: "Role", ar: "الدور", tr: "Rol" },
  f_pagePermissions: { de: "Seitenrechte", en: "Page permissions", ar: "صلاحيات الصفحات", tr: "Sayfa izinleri" },
  f_approvalPages: { de: "Freigabe nötig für", en: "Approval needed for", ar: "صفحات تحتاج موافقة", tr: "Onay gereken" },
  f_email: { de: "E-Mail", en: "Email", ar: "البريد الإلكتروني", tr: "E-posta" },
  f_fullName: { de: "Name", en: "Name", ar: "الاسم", tr: "Ad" },
  f_amount: { de: "Betrag", en: "Amount", ar: "المبلغ", tr: "Tutar" },
  f_totalGross: { de: "Summe", en: "Total", ar: "المجموع", tr: "Toplam" },
  f_paidAmount: { de: "Bezahlt", en: "Paid", ar: "المدفوع", tr: "Ödenen" },
  f_format: { de: "Format", en: "Format", ar: "الصيغة", tr: "Biçim" },
  f_page: { de: "Seite", en: "Page", ar: "الصفحة", tr: "Sayfa" },
  f_filters: { de: "Filter", en: "Filters", ar: "الفلاتر", tr: "Filtreler" },
  f_rows: { de: "Zeilen", en: "Rows", ar: "عدد الصفوف", tr: "Satır" },
  f_reason: { de: "Grund", en: "Reason", ar: "السبب", tr: "Sebep" },
  f_blocked: { de: "Geschlossen", en: "Closed", ar: "مغلق", tr: "Kapalı" },
  f_customer: { de: "Kunde", en: "Customer", ar: "الزبون", tr: "Müşteri" },
  f_note: { de: "Begründung", en: "Note", ar: "الملاحظة", tr: "Not" },
  f_kind: { de: "Art", en: "Kind", ar: "النوع", tr: "Tür" },
  f_answers: { de: "Buchungsangaben", en: "Booking details", ar: "بيانات الحجز", tr: "Rezervasyon bilgileri" },
  f_zones: { de: "Servicegebiete", en: "Service areas", ar: "مناطق الخدمة", tr: "Hizmet bölgeleri" },
});

type Tx = TextFn<typeof TEXT>;

/** The dot colour of each kind on the timeline. */
const KIND_COLOUR: Record<AuditKind, string> = {
  create: "#3f705a",
  update: "#3d5a99",
  delete: "#b7122b",
  payment: "#a0661c",
  export: "#7a3e8f",
  approval: "#d71635",
  import: "#2f7d6d",
};

const PAGE_SIZE = 50;

interface Filters {
  kind: AuditKind | "";
  actorId: string;
  range: DayRange;
  search: string;
}

const EMPTY: Filters = { kind: "", actorId: "", range: { from: "", to: "" }, search: "" };

export default function AuditLogPage() {
  const { sdk, user, loading: authLoading } = useApi();
  const cache = useQueryClient();
  useRealtimeEvent("audit.changed", () => { void cache.invalidateQueries({ queryKey: ["admin", "audit"] }); });
  const { locale } = useI18n();
  const tx = useText(TEXT);

  const [filters, setFilters] = useState<Filters>(EMPTY);
  const [search, setSearch] = useState("");
  const [open, setOpen] = useState<string | null>(null);

  useEffect(() => {
    const timer = setTimeout(() => setSearch(filters.search.trim()), 300);
    return () => clearTimeout(timer);
  }, [filters.search]);

  const query = useMemo(() => buildQuery({ ...filters, search }), [filters, search]);
  // The export takes the same filters as the list, without the page size.
  const exportFilters = useMemo(() => {
    const { limit: _limit, ...rest } = query;
    void _limit;
    return rest;
  }, [query]);
  const ready = !authLoading && Boolean(user);

  const facets = useQuery({
    queryKey: ["admin", "audit", "facets"],
    queryFn: () => sdk.http.get<AuditFacets>("/api/audit/facets"),
    enabled: ready,
  });

  const list = useInfiniteQuery({
    queryKey: ["admin", "audit", "list", query],
    queryFn: ({ pageParam }) => sdk.http.get<AuditPage>("/api/audit", { ...query, ...(pageParam ? { cursor: pageParam } : {}) }),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor,
    enabled: ready,
    // New entries appear on their own: the first page is re-read while the page is open.
    refetchInterval: 15_000,
  });

  const items = list.data?.pages.flatMap((page) => page.items) ?? [];
  const timeFormat = new Intl.DateTimeFormat(dateTag(locale), { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
  const hasFilters = filters.kind !== "" || filters.actorId !== "" || filters.range.from !== "" || filters.range.to !== "" || filters.search !== "";
  const control = { height: 38, maxWidth: "100%", minWidth: 0, padding: "0 10px", border: "1px solid #cfd3cb", borderRadius: 6, background: "#ffffff", fontSize: 12.5, color: "#252b28" } as const;

  return (
    <AdminShell view="logs">
      <section style={{ display: "flex", flexDirection: "column", gap: 16 }}>
        <div>
          <h1 style={{ fontSize: 30, fontWeight: 600, lineHeight: 1.2 }}>{tx("title")}</h1>
          <p style={{ color: "#737870", fontSize: 13, marginTop: 6, maxWidth: 720 }}>{tx("lead")}</p>
        </div>

        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
          <select aria-label={tx("allActors")} value={filters.actorId} onChange={(event) => setFilters((f) => ({ ...f, actorId: event.target.value }))} style={control}>
            <option value="">{tx("allActors")}</option>
            {(facets.data?.actors ?? []).map((actor) => (
              <option key={actor.id} value={actor.id}>
                {actor.fullName} ({actor.email})
              </option>
            ))}
          </select>
          <select aria-label={tx("type")} value={filters.kind} onChange={(event) => setFilters((f) => ({ ...f, kind: event.target.value as AuditKind | "" }))} style={control}>
            <option value="">{tx("allKinds")}</option>
            {AUDIT_KINDS.map((kind) => (
              <option key={kind} value={kind}>
                {tx(`kind_${kind}`)}
              </option>
            ))}
          </select>
          <DateRangePicker value={filters.range} onChange={(range) => setFilters((f) => ({ ...f, range }))} />
          <input
            type="search"
            value={filters.search}
            placeholder={tx("search")}
            aria-label={tx("search")}
            onChange={(event) => setFilters((f) => ({ ...f, search: event.target.value }))}
            style={{ ...control, flex: "1 1 220px", minWidth: 0 }}
          />
          <ExportButton dataset="audit" filters={exportFilters} title={tx("exportTitle")} fileName="audit-log" />
          {hasFilters ? (
            <button type="button" onClick={() => setFilters(EMPTY)} style={{ ...control, fontWeight: 600, cursor: "pointer" }}>
              {tx("clear")}
            </button>
          ) : null}
        </div>

        {list.isError ? <div role="alert" className="a-note is-error">{tx("loadFailed")}</div> : null}

        <div style={{ background: "#ffffff", border: "1px solid #e3e5de", borderRadius: 12, overflow: "hidden" }}>
          {list.isLoading
            ? Array.from({ length: 5 }, (_, i) => (
                <div key={i} style={{ padding: "14px 18px", borderBottom: "1px solid #eef0ea" }}>
                  <div className="a-skel" style={{ height: 18 }} />
                </div>
              ))
            : null}

          {!list.isLoading && items.length === 0 && !list.isError ? (
            <p style={{ padding: "40px 18px", textAlign: "center", color: "#737870", fontSize: 13 }}>{tx("empty")}</p>
          ) : null}

          <ol style={{ listStyle: "none", margin: 0, padding: 0 }}>
            {items.map((item) => {
              const kind = auditKindOf(item.action);
              const isOpen = open === item.id;
              return (
                <li key={item.id} style={{ borderBottom: "1px solid #eef0ea" }}>
                  <button
                    type="button"
                    aria-expanded={isOpen}
                    onClick={() => setOpen(isOpen ? null : item.id)}
                    style={{ display: "flex", alignItems: "flex-start", gap: 12, width: "100%", padding: "13px 18px", border: 0, background: isOpen ? "#fafaf7" : "#ffffff", textAlign: "start", color: "#252b28", cursor: "pointer" }}
                  >
                    <i aria-hidden="true" style={{ display: "block", width: 9, height: 9, marginTop: 5, borderRadius: "50%", background: KIND_COLOUR[kind], flex: "none" }} />
                    <span style={{ flex: 1, minWidth: 0, fontSize: 13.5, lineHeight: 1.5 }}>
                      <bdi>{describe(item, tx, locale)}</bdi>
                      <span style={{ color: "#737870" }}> – </span>
                      <time dateTime={item.createdAt} style={{ color: "#737870", fontSize: 12.5, whiteSpace: "nowrap" }}>
                        {timeFormat.format(new Date(item.createdAt))}
                      </time>
                    </span>
                    <span style={{ fontSize: 11, fontWeight: 650, color: KIND_COLOUR[kind], whiteSpace: "nowrap" }}>{tx(`kind_${kind}`)}</span>
                  </button>
                  {isOpen ? <Details item={item} tx={tx} locale={locale} timeFormat={timeFormat} /> : null}
                </li>
              );
            })}
          </ol>

          {items.length > 0 ? (
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, padding: "12px 18px", fontSize: 12, color: "#737870" }}>
              <span>{tx("shown", { n: items.length })}</span>
              {list.hasNextPage ? (
                <button type="button" disabled={list.isFetchingNextPage} onClick={() => void list.fetchNextPage()} style={{ ...control, fontWeight: 600, cursor: "pointer" }}>
                  {tx("more")}
                </button>
              ) : null}
            </div>
          ) : null}
        </div>
      </section>
    </AdminShell>
  );
}

// ── Reading an entry ──────────────────────────────────────────────────────

type Changes = Record<string, unknown>;

function changesOf(item: AuditItem): Changes {
  return item.changes && typeof item.changes === "object" && !Array.isArray(item.changes) ? (item.changes as Changes) : {};
}

/** A `{ from, to }` pair, if that is what a field holds. */
function pairOf(value: unknown): { from: unknown; to: unknown } | null {
  if (value && typeof value === "object" && !Array.isArray(value) && "to" in value) {
    const pair = value as { from?: unknown; to?: unknown };
    return { from: pair.from ?? null, to: pair.to ?? null };
  }
  return null;
}

function actorOf(item: AuditItem, tx: Tx): string {
  if (item.actorIsSystem) return tx("system");
  return item.actorName ?? item.actorEmail ?? tx("someone");
}

/** "order UP-2026-000001", "invoice RE-2026-0004", … */
function thingOf(item: AuditItem, tx: Tx): string {
  // Older entries carry no label, but many wrote the number into their changes ("AN-2026-0716").
  const written = (item.changes as Record<string, unknown> | null)?.number;
  const label = item.entityLabel ?? (typeof written === "string" && written ? written : null) ?? item.entityId ?? "";
  const key = `e_${item.entityType}`;
  if (key in TEXT) return tx(key as keyof typeof TEXT, { x: label }).trim();
  return tx("e_generic", { type: item.entityType.replace(/_/g, " "), x: label }).trim();
}

function amountOf(value: unknown): string {
  const n = typeof value === "number" ? value : typeof value === "string" ? Number.parseFloat(value) : Number.NaN;
  return Number.isFinite(n) ? money(n) : String(value ?? "");
}

/** The one-line sentence the timeline shows. */
function describe(item: AuditItem, tx: Tx, locale: string): string {
  const changes = changesOf(item);
  const who = actorOf(item, tx);
  const what = thingOf(item, tx);
  const statusName = (value: unknown) => (typeof value === "string" && value in STATUS_TEXT ? STATUS_TEXT[value as keyof typeof STATUS_TEXT][locale as "de"] : String(value ?? ""));
  const approvalKind = (value: unknown) => {
    const key = `k_${String(value ?? "").replace(".", "_")}`;
    return key in TEXT ? tx(key as keyof typeof TEXT) : String(value ?? "");
  };

  switch (item.action) {
    case "order.created": {
      const team = typeof changes.team === "string" ? changes.team : null;
      return tx("s_orderCreated", { who, what }) + (team ? tx("s_orderRouted", { team }) : "");
    }
    case "order.updated": {
      const parts = ["price", "team", "internalNotes", "answers", "vehicle"].filter((key) => key in changes);
      const extra = Object.keys(changes).filter((key) => !["teamId", "vehicleId", "columns"].includes(key)).length - 1;
      const more = extra > 0 ? tx("s_more", { n: extra }) : "";
      const price = pairOf(changes.price);
      if (price) return tx("s_price", { who, what, from: amountOf(price.from), to: amountOf(price.to) }) + more;
      const team = pairOf(changes.team);
      if (team) {
        if (!team.to) return tx("s_teamCleared", { who, what }) + more;
        if (!team.from) return tx("s_teamSet", { who, what, to: String(team.to) }) + more;
        return tx("s_team", { who, what, from: String(team.from), to: String(team.to) }) + more;
      }
      return tx("s_updated", { who, what }) + (parts.length > 1 ? tx("s_more", { n: parts.length - 1 }) : "");
    }
    case "order.status_changed": {
      const status = pairOf(changes.status);
      if (status) return tx("s_status", { who, what, from: statusName(status.from), to: statusName(status.to) });
      return tx("s_updated", { who, what });
    }
    case "invoice.created":
      return tx("s_invoiceCreated", { who, what, amount: amountOf(changes.totalGross) });
    case "invoice.paid":
      return tx("s_invoicePaid", { who, what });
    case "invoice.payment_undone":
      return tx("s_invoiceUnpaid", { who, what });
    case "invoice.marked_sent":
      return tx("s_invoiceSent", { who, what });
    case "invoice.sent":
      return tx("s_invoiceMailed", { who, what });
    case "invoice.cancelled":
      return tx("s_invoiceCancelled", { who, what });
    case "payment.recorded":
      return tx("s_payment", { who, what, amount: amountOf(changes.amount) });
    case "user.updated": {
      const role = pairOf(changes.role);
      if (role) return tx("s_role", { who, what, from: String(role.from ?? "—"), to: String(role.to ?? "—") });
      if ("pagePermissions" in changes || "approvalPages" in changes) return tx("s_pages", { who, what });
      return tx("s_updated", { who, what });
    }
    case "calendar.day_updated": {
      const blocked = pairOf(changes.blocked);
      return tx(blocked?.to ? "s_dayClosed" : "s_dayOpened", { who, what });
    }
    case "approval.requested":
      return tx("s_approvalRequested", { who, kind: `${approvalKind(changes.kind)}${item.entityLabel ? ` · ${item.entityLabel}` : ""}` });
    case "approval.approved":
      return tx("s_approvalApproved", { who, kind: `${approvalKind(changes.kind)}${item.entityLabel ? ` · ${item.entityLabel}` : ""}` });
    case "approval.rejected":
      return tx("s_approvalRejected", { who, kind: `${approvalKind(changes.kind)}${item.entityLabel ? ` · ${item.entityLabel}` : ""}` });
    case "approval.failed":
      return tx("s_approvalFailed", { who, kind: `${approvalKind(changes.kind)}${item.entityLabel ? ` · ${item.entityLabel}` : ""}` });
    case "site.image_uploaded":
    case "site.video_uploaded":
    case "claim.photo_uploaded":
      // "Owner hat ein Foto hochgeladen (umzug.jpg)": the file the person picked, not the storage key.
      return tx(item.action === "site.video_uploaded" ? "s_videoUploaded" : "s_photoUploaded", { who, file: String(changes.originalName ?? item.entityId ?? "—") });
    case "invoice.imported":
      return tx("s_import", { who, file: String(changes.fileName ?? item.entityLabel ?? "—"), rows: String(changes.rows ?? "—") });
    default:
      break;
  }

  const kind = auditKindOf(item.action);
  if (kind === "export") {
    const page = typeof changes.page === "string" && `p_${changes.page}` in TEXT ? tx(`p_${changes.page}` as keyof typeof TEXT) : what;
    return tx("s_export", { who, page, format: String(changes.format ?? "—"), rows: String(changes.rows ?? "—") });
  }
  if (kind === "create") return tx("s_created", { who, what });
  if (kind === "delete") return tx("s_deleted", { who, what });
  return tx("s_updated", { who, what });
}

/** A value as the details table shows it. */
function show(value: unknown, tx: Tx, field: string): string {
  if (value === null || value === undefined || value === "") return `(${tx("empty_value")})`;
  if (typeof value === "boolean") return tx(value ? "yes" : "no");
  if (["price", "amount", "totalGross", "paidAmount"].includes(field)) return amountOf(value);
  if (Array.isArray(value)) return value.length ? value.map((part) => show(part, tx, "")).join(", ") : `(${tx("empty_value")})`;
  if (typeof value === "object") {
    return Object.entries(value as Record<string, unknown>)
      .filter(([, inner]) => inner !== null && inner !== undefined && inner !== "")
      .map(([key, inner]) => `${key}: ${show(inner, tx, key)}`)
      .join(" · ");
  }
  return String(value);
}

function fieldName(field: string, tx: Tx): string {
  const key = `f_${field}`;
  return key in TEXT ? tx(key as keyof typeof TEXT) : field;
}

/** Where the changed thing lives in the dashboard, when it has a page. */
function linkOf(item: AuditItem, locale: string): string | null {
  if (!item.entityId) return null;
  const base = `/${locale}`;
  switch (item.entityType) {
    case "order":
      return `${base}${ADMIN_PATHS.orders}/${item.entityId}`;
    case "invoice":
      return `${base}${ADMIN_PATHS.invoices}/${item.entityId}/druck`;
    case "user":
      return `${base}${ADMIN_PATHS.users}`;
    case "approval":
      return `${base}${ADMIN_PATHS.approvals}`;
    case "sales_quote":
      return `${base}${ADMIN_PATHS.quotes}?id=${encodeURIComponent(item.entityId)}`;
    case "job":
      return `${base}${ADMIN_PATHS.jobs}?job=${encodeURIComponent(item.entityId)}`;
    case "service_zone":
      return `${base}${ADMIN_PATHS.zones}`;
    case "day":
      return `${base}${ADMIN_PATHS.calendar}`;
    default:
      return null;
  }
}

function Details({ item, tx, locale, timeFormat }: { item: AuditItem; tx: Tx; locale: string; timeFormat: Intl.DateTimeFormat }) {
  const changes = changesOf(item);
  const hidden = new Set(["teamId", "vehicleId", "columns", "orderId", "approvalId", "invoiceId"]);
  const rows: { field: string; from?: string; to: string }[] = [];

  for (const [field, value] of Object.entries(changes)) {
    if (hidden.has(field)) continue;
    // Booking answers: one row per answer.
    if (field === "answers" && value && typeof value === "object" && !Array.isArray(value)) {
      for (const [answer, inner] of Object.entries(value as Record<string, unknown>)) {
        const pair = pairOf(inner);
        rows.push(pair ? { field: answer, from: show(pair.from, tx, answer), to: show(pair.to, tx, answer) } : { field: answer, to: show(inner, tx, answer) });
      }
      continue;
    }
    const pair = pairOf(value);
    if (pair) rows.push({ field: fieldName(field, tx), from: show(pair.from, tx, field), to: show(pair.to, tx, field) });
    else rows.push({ field: fieldName(field, tx), to: show(value, tx, field) });
  }

  const link = linkOf(item, locale);
  const facts: [string, string][] = [
    [tx("when"), timeFormat.format(new Date(item.createdAt))],
    [tx("who"), [item.actorName, item.actorEmail].filter(Boolean).join(" · ") || actorOf(item, tx)],
    [tx("what"), thingOf(item, tx)],
    [tx("type"), tx(`kind_${auditKindOf(item.action)}`)],
    [tx("key"), item.action],
    ...(item.ipAddress ? ([[tx("ip"), item.ipAddress]] as [string, string][]) : []),
  ];
  const cell = { padding: "7px 10px", borderBottom: "1px solid #eef0ea", textAlign: "start" as const, verticalAlign: "top" as const, fontSize: 12.5 };

  return (
    <div style={{ padding: "4px 18px 16px 39px", background: "#fafaf7", display: "flex", flexDirection: "column", gap: 12 }}>
      <dl style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill,minmax(min(100%,220px),1fr))", gap: "6px 16px", margin: 0 }}>
        {facts.map(([label, value]) => (
          <div key={label} style={{ minWidth: 0 }}>
            <dt style={{ fontSize: 10.5, fontWeight: 650, color: "#737870" }}>{label}</dt>
            <dd style={{ margin: 0, fontSize: 12.5, overflowWrap: "anywhere" }}>
              <bdi>{value}</bdi>
            </dd>
          </div>
        ))}
      </dl>
      {link ? (
        <Link href={link} style={{ alignSelf: "flex-start", fontSize: 12.5, fontWeight: 600, color: "#d71635" }}>
          {tx("open")} → <bdi>{thingOf(item, tx)}</bdi>
        </Link>
      ) : null}
      {rows.length === 0 ? (
        <p style={{ margin: 0, fontSize: 12.5, color: "#737870" }}>{tx("noChanges")}</p>
      ) : (
        <div style={{ overflowX: "auto" }}>
          <table style={{ width: "100%", borderCollapse: "collapse", background: "#ffffff", border: "1px solid #e3e5de", borderRadius: 8 }}>
            <thead>
              <tr style={{ background: "#f5f5f0" }}>
                <th style={cell}>{tx("field")}</th>
                <th style={cell}>{tx("before")}</th>
                <th style={cell}>{tx("after")}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row, index) => (
                <tr key={`${row.field}-${index}`}>
                  <td style={{ ...cell, fontWeight: 600 }}>
                    <bdi>{row.field}</bdi>
                  </td>
                  <td style={{ ...cell, color: "#737870" }}>
                    <bdi>{row.from ?? "—"}</bdi>
                  </td>
                  <td style={cell}>
                    <bdi>{row.to}</bdi>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

/**
 * The filters as API query parameters. Days become instants at the viewer's
 * own midnight, and the end day is made inclusive by asking for everything
 * before the following midnight.
 */
function buildQuery(filters: Filters): Record<string, string | number> {
  const query: Record<string, string | number> = { limit: PAGE_SIZE };
  if (filters.kind) query.kind = filters.kind;
  if (filters.actorId) query.actorId = filters.actorId;
  if (filters.search) query.search = filters.search;

  const from = filters.range.from ? localMidnight(filters.range.from, 0) : null;
  const to = filters.range.to ? localMidnight(filters.range.to, 1) : null;
  if (from && (!to || from < to)) query.from = from.toISOString();
  if (to && (!from || from < to)) query.to = to.toISOString();
  return query;
}

function localMidnight(day: string, offsetDays: number): Date | null {
  const [year, month, date] = day.split("-").map((part) => Number.parseInt(part, 10));
  if (!year || !month || !date) return null;
  return new Date(year, month - 1, date + offsetDays);
}
