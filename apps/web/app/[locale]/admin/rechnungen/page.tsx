"use client";

import { INVOICE_STATUS_LABELS, prefixed } from "@mon/core";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState, type CSSProperties } from "react";

import { AdminShell, useToast } from "@/app/components/admin/AdminShell";
import { DateRangePicker, inDayRange, type DayRange } from "@/app/components/admin/DateRange";
import { ExportButton } from "@/app/components/admin/ExportButton";
import { ShowMoreButton, useShowMore } from "@/app/components/admin/ShowMore";
import { FilterBar, FilterSelect, SearchField, matchesText } from "@/app/components/admin/FilterSelect";

import { InvoiceImport } from "./InvoiceImport";
import { downloadFrom, useMyApprovals, type ApprovalAnswer } from "@/lib/admin/approvals";
import { STATUS_TEXT, dateTag, dayKey, formatDate, money, type OrderStatus } from "@/lib/admin/format";
import { ADMIN_PATHS } from "@/lib/admin/nav";
import { defineText, useText } from "@/lib/admin/text";
import { ApiError, useApi } from "@/lib/api";
import { useI18n } from "@/lib/i18n/provider";

import { ExportMenu, FilesDialog, SendDialog, useInvoiceExport, type SendChoice } from "./invoice-actions";
import { INVOICE_COLOURS, type Invoice } from "./invoice-types";
import styles from "./page.module.css";

/**
 * Invoices & payments, as the admin prototype draws it: what is unpaid,
 * overdue and paid this month, the invoices with their row actions (PDF,
 * send, reminder, mark as paid and undo), the orders ready to invoice and the
 * invoice details from Settings, plus the accountant's DATEV export.
 *
 * Unlike the prototype, an invoice is issued by the API as a snapshot with
 * the year's next number, and sending and reminding email the customer.
 */

const TEXT = defineText({
  title: { de: "Rechnungen & Zahlungen", en: "Invoices & payments", ar: "الفواتير والمدفوعات", tr: "Faturalar ve ödemeler" },
  sub: {
    de: "Das Archiv Ihrer Rechnungen: ansehen, senden, exportieren und von Hand neue anlegen. Zahlungen verbuchen Sie im Auftrag; Erinnerungen und Mahnungen gehen automatisch hinaus.",
    en: "Your invoice archive: view, send, export and create new ones by hand. Payments are booked on the order; reminders and dunning go out on their own.",
    ar: "أرشيف الفواتير: عرض وإرسال وتصدير وإنشاء فواتير يدوية. تُسجَّل الدفعات من صفحة الطلب، وتُرسَل التذكيرات والإنذارات تلقائياً.",
    tr: "Fatura arşiviniz: görüntüleyin, gönderin, dışa aktarın ve elle yenilerini oluşturun. Ödemeler siparişte kaydedilir; hatırlatma ve ihtarlar kendiliğinden gider.",
  },
  datev: { de: "Export für Steuerberater", en: "Export for accountant", ar: "تصدير للمحاسب", tr: "Muhasebeci için dışa aktar" },
  datevMonth: { de: "Monat für den Export", en: "Export month", ar: "شهر التصدير", tr: "Dışa aktarma ayı" },
  exportFormat: { de: "Dateiformat für den Steuerberater", en: "Accountant export format", ar: "صيغة التصدير للمحاسب", tr: "Muhasebeci dışa aktarma biçimi" },
  exportXlsx: { de: "Excel (XLSX) · Übersicht", en: "Excel (XLSX) · Overview", ar: "Excel (XLSX) · كشف منسّق", tr: "Excel (XLSX) · Genel bakış" },
  exportCsv: { de: "DATEV (CSV) · Import", en: "DATEV (CSV) · Import", ar: "DATEV (CSV) · للاستيراد", tr: "DATEV (CSV) · İçe aktarma" },
  exported: { de: "Datei für {month} heruntergeladen", en: "File for {month} downloaded", ar: "تم تنزيل ملف شهر {month}", tr: "{month} dosyası indirildi" },
  exportFailed: { de: "Der Export ist fehlgeschlagen.", en: "The export failed.", ar: "فشل التصدير.", tr: "Dışa aktarma başarısız oldu." },
  kUnpaid: { de: "Offen", en: "Unpaid", ar: "غير مدفوع", tr: "Ödenmemiş" },
  stillOpen: { de: "offen {v}", en: "{v} open", ar: "المتبقي {v}", tr: "{v} açık" },
  kOverdue: { de: "Überfällig", en: "Overdue", ar: "متأخر", tr: "Gecikmiş" },
  // Invoices paid in full; deposits on orders are not invoices.
  kPaidMonth: { de: "Rechnungen bezahlt (dieser Monat)", en: "Invoices paid this month", ar: "فواتير مدفوعة هذا الشهر", tr: "Bu ay ödenen faturalar" },
  kReady: { de: "Bereit zur Abrechnung", en: "Ready to invoice", ar: "جاهزة للفوترة", tr: "Faturalanmaya hazır" },
  all: { de: "Alle", en: "All", ar: "الكل", tr: "Tümü" },
  fStatus: { de: "Status", en: "Status", ar: "الحالة", tr: "Durum" },
  fDate: { de: "Datum", en: "Date", ar: "التاريخ", tr: "Tarih" },
  fIssued: { de: "Rechnungsdatum", en: "Invoice date", ar: "تاريخ الفاتورة", tr: "Fatura tarihi" },
  fDue: { de: "Fälligkeit", en: "Due date", ar: "تاريخ الاستحقاق", tr: "Vade tarihi" },
  fSearch: { de: "Nummer, Kunde, Firma, E-Mail oder Auftrag", en: "Number, customer, company, email or order", ar: "الرقم أو العميل أو الشركة أو البريد أو الطلب", tr: "Numara, müşteri, şirket, e-posta veya sipariş" },
  fNone: { de: "Keine Rechnung passt zu diesen Filtern.", en: "No invoice matches these filters.", ar: "لا توجد فاتورة تطابق هذه الفلاتر.", tr: "Bu filtrelere uyan fatura yok." },
  ...prefixed("st_", INVOICE_STATUS_LABELS),
  colNo: { de: "Rechnung", en: "Invoice", ar: "الفاتورة", tr: "Fatura" },
  colCustomer: { de: "Kunde", en: "Customer", ar: "الزبون", tr: "Müşteri" },
  colDate: { de: "Datum", en: "Date", ar: "التاريخ", tr: "Tarih" },
  colDue: { de: "Fällig", en: "Due", ar: "الاستحقاق", tr: "Vade" },
  colAmount: { de: "Betrag", en: "Amount", ar: "المبلغ", tr: "Tutar" },
  files: { de: "Dateien", en: "Files", ar: "الملفات", tr: "Dosyalar" },
  newInvoice: { de: "Neue Rechnung", en: "New invoice", ar: "فاتورة جديدة", tr: "Yeni fatura" },
  send: { de: "Senden", en: "Send", ar: "إرسال", tr: "Gönder" },
  noAddress: { de: "Adresse fehlt", en: "Address missing", ar: "العنوان ناقص", tr: "Adres eksik" },
  addAddress: { de: "Adresse eintragen", en: "Add address", ar: "إضافة العنوان", tr: "Adres ekle" },
  addressAsk: { de: "Rechnungsadresse für {n} (Straße Hausnummer, PLZ Ort):", en: "Billing address for {n} (street and number, postcode and town):", ar: "عنوان الفاتورة {n} (الشارع والرقم، الرمز البريدي والمدينة):", tr: "{n} için fatura adresi (sokak ve numara, posta kodu ve şehir):" },
  addressShort: { de: "Bitte die vollständige Adresse eintragen (mindestens 8 Zeichen).", en: "Please enter the full address (at least 8 characters).", ar: "يرجى إدخال العنوان كاملاً (8 أحرف على الأقل).", tr: "Lütfen adresin tamamını girin (en az 8 karakter)." },
  addressSaved: { de: "Adresse auf {n} eingetragen.", en: "Address added to {n}.", ar: "أُضيف العنوان إلى {n}.", tr: "Adres {n} faturasına eklendi." },
  remind: { de: "Erinnerung", en: "Reminder", ar: "تذكير", tr: "Hatırlatma" },
  dun2: { de: "1. Mahnung", en: "1st notice", ar: "الإنذار الأول", tr: "1. ihtar" },
  dun3: { de: "Letzte Mahnung", en: "Final notice", ar: "الإنذار الأخير", tr: "Son ihtar" },
  markPaid: { de: "Als bezahlt markieren", en: "Mark as paid", ar: "تسجيل كمدفوعة", tr: "Ödendi olarak işaretle" },
  unpay: { de: "Zahlung zurücknehmen", en: "Undo payment", ar: "إلغاء تسجيل الدفع", tr: "Ödemeyi geri al" },
  cancelInv: { de: "Stornieren", en: "Cancel invoice", ar: "إلغاء الفاتورة", tr: "Faturayı iptal et" },
  cancelDraftAsk: { de: "Entwurf {n} verwerfen? Er wurde nie versendet; die Nummer bleibt als storniert erhalten.", en: "Discard draft {n}? It was never sent; the number stays on record as cancelled.", ar: "تجاهل المسودة {n}؟ لم تُرسل أبداً، ويبقى رقمها مسجلاً كملغى.", tr: "{n} taslağı atılsın mı? Hiç gönderilmedi; numara iptal olarak kayıtta kalır." },
  cancelSentAsk: { de: "Rechnung {n} stornieren? Es wird eine Stornorechnung mit eigener Nummer erstellt und an den Kunden gesendet; die Rechnung selbst bleibt unverändert.\n\nGrund (optional, steht auf der Stornorechnung):", en: "Cancel invoice {n}? A cancellation invoice with its own number is issued and sent to the customer; the invoice itself stays unchanged.\n\nReason (optional, printed on the cancellation invoice):", ar: "إلغاء الفاتورة {n}؟ ستُنشأ فاتورة إلغاء برقم خاص وتُرسل للزبون، وتبقى الفاتورة نفسها دون تغيير.\n\nالسبب (اختياري، يُطبع على فاتورة الإلغاء):", tr: "{n} faturası iptal edilsin mi? Kendi numarasıyla bir iptal faturası oluşturulup müşteriye gönderilir; faturanın kendisi değişmez.\n\nNeden (isteğe bağlı, iptal faturasına yazılır):" },
  cancelledToast: { de: "Storniert.", en: "Cancelled.", ar: "تم الإلغاء.", tr: "İptal edildi." },
  stornoToast: { de: "Stornorechnung {n} erstellt und an den Kunden gesendet.", en: "Cancellation invoice {n} issued and sent to the customer.", ar: "أُنشئت فاتورة الإلغاء {n} وأُرسلت للزبون.", tr: "{n} iptal faturası oluşturuldu ve müşteriye gönderildi." },
  stornoPdf: { de: "Stornorechnung {n}", en: "Cancellation invoice {n}", ar: "فاتورة الإلغاء {n}", tr: "İptal faturası {n}" },
  reminders: { de: "{n} Erinnerung(en)", en: "{n} reminder(s)", ar: "التذكيرات: {n}", tr: "{n} hatırlatma" },
  none: { de: "Keine Rechnungen in dieser Ansicht.", en: "No invoices in this view.", ar: "لا توجد فواتير هنا.", tr: "Bu görünümde fatura yok." },
  readyTitle: { de: "BEREIT ZUR ABRECHNUNG", en: "READY TO INVOICE", ar: "جاهزة للفوترة", tr: "FATURALANMAYA HAZIR" },
  // Said as the rule is (assertInvoiceable): a confirmed order without any
  // payment is not ready yet, which "or confirmed" suggested it was.
  readySub: {
    de: "Erledigte Aufträge und Aufträge mit einer erfassten Zahlung, noch ohne Rechnung.",
    en: "Completed orders, and orders with a payment recorded, that have no invoice yet.",
    ar: "الطلبات المنجزة والطلبات التي سُجّلت لها دفعة، ولم تصدر لها فاتورة بعد.",
    tr: "Tamamlanmış ve ödemesi kaydedilmiş, henüz faturası olmayan siparişler.",
  },
  create: { de: "Rechnung erstellen", en: "Create invoice", ar: "إنشاء فاتورة", tr: "Fatura oluştur" },
  refundTitle: { de: "ERSTATTUNGEN OFFEN", en: "REFUNDS DUE", ar: "مبالغ مستحقة الإرجاع", tr: "BEKLEYEN İADELER" },
  refundSub: {
    de: "Aufträge, für die mehr bezahlt wurde, als sie kosten – meist nach einer Stornierung. Den Betrag zurückzahlen und im Auftrag als Erstattung verbuchen.",
    en: "Orders paid for more than they cost, usually after a cancellation. Pay the amount back and book it as a refund on the order.",
    ar: "طلبات دُفع لها أكثر من قيمتها، غالباً بعد الإلغاء. أعد المبلغ إلى الزبون وسجّله في الطلب كاسترجاع.",
    tr: "Tutarından fazla ödenmiş siparişler, genellikle iptalden sonra. Tutarı geri ödeyin ve siparişte iade olarak kaydedin.",
  },
  refundOpen: { de: "Zum Auftrag", en: "Open order", ar: "فتح الطلب", tr: "Siparişi aç" },
  kDrafts: { de: "Entwürfe zu versenden", en: "Drafts to send", ar: "مسودات بانتظار الإرسال", tr: "Gönderilecek taslaklar" },
  details: { de: "RECHNUNGSDATEN", en: "INVOICE DETAILS", ar: "بيانات الفاتورة", tr: "FATURA BİLGİLERİ" },
  iban: { de: "IBAN", en: "IBAN", ar: "IBAN", tr: "IBAN" },
  vatId: { de: "USt-IdNr.", en: "VAT ID", ar: "رقم ضريبة القيمة المضافة", tr: "KDV kimlik numarası" },
  taxNumber: { de: "Steuernummer", en: "Tax number", ar: "الرقم الضريبي", tr: "Vergi numarası" },
  terms: { de: "Zahlungsziel (Tage)", en: "Payment term (days)", ar: "مهلة الدفع (أيام)", tr: "Ödeme süresi (gün)" },
  fromSettings: {
    de: "Diese Angaben werden unter Einstellungen angelegt. Felder, die dort noch fehlen, können hier nicht gespeichert werden.",
    en: "These details are set up in Settings. A field Settings does not have yet cannot be saved here.",
    ar: "تُضبط هذه البيانات في الإعدادات. الحقول غير الموجودة هناك بعد لا يمكن حفظها هنا.",
    tr: "Bu bilgiler Ayarlar'da tanımlanır. Ayarlar'da henüz olmayan bir alan burada kaydedilemez.",
  },
  needTax: {
    de: "Eine Rechnung braucht die Steuernummer oder die USt-IdNr.",
    en: "An invoice needs the tax number or the VAT ID.",
    ar: "تحتاج الفاتورة إلى الرقم الضريبي أو رقم ضريبة القيمة المضافة.",
    tr: "Bir faturada vergi numarası veya KDV kimlik numarası bulunmalıdır.",
  },
  saved: { de: "Gespeichert", en: "Saved", ar: "تم الحفظ", tr: "Kaydedildi" },
  badTerm: { de: "Bitte eine Zahl von 0 bis 365 eingeben.", en: "Enter a number from 0 to 365.", ar: "أدخل رقماً من 0 إلى 365.", tr: "0 ile 365 arasında bir sayı girin." },
  created: { de: "Rechnung {number} erstellt", en: "Invoice {number} created", ar: "تم إنشاء الفاتورة {number}", tr: "{number} numaralı fatura oluşturuldu" },
  failedFiles: { de: "{n} Datei(en) konnten nicht hochgeladen werden. Bitte unter „Dateien“ erneut versuchen.", en: "{n} file(s) could not be uploaded. Try again under Files.", ar: "تعذّر رفع {n} من الملفات. أعد المحاولة من زر «الملفات».", tr: "{n} dosya yüklenemedi. Dosyalar altından tekrar deneyin." },
  pendingFiles: { de: "Die gewählten Dateien nach der Freigabe unter „Dateien“ hochladen.", en: "Upload the chosen files under Files after the approval.", ar: "ارفع الملفات المختارة من زر «الملفات» بعد الموافقة.", tr: "Seçilen dosyaları onaydan sonra Dosyalar altından yükleyin." },
  sentTo: { de: "Rechnung an {email} gesendet", en: "Invoice sent to {email}", ar: "أُرسلت الفاتورة إلى {email}", tr: "Fatura {email} adresine gönderildi" },
  remindedTo: { de: "Erinnerung an {email} gesendet", en: "Reminder sent to {email}", ar: "أُرسل التذكير إلى {email}", tr: "Hatırlatma {email} adresine gönderildi" },
  outbox: {
    de: "Testmodus: Die E-Mail an {email} liegt im Postausgang und wurde nicht zugestellt.",
    en: "Test mode: the email to {email} is in the outbox and was not delivered.",
    ar: "وضع التجربة: الرسالة إلى {email} محفوظة في صندوق الصادر ولم تُسلَّم.",
    tr: "Test modu: {email} adresine e-posta giden kutusunda, teslim edilmedi.",
  },
  paidToast: { de: "Als bezahlt markiert", en: "Marked as paid", ar: "تم تسجيل الدفع", tr: "Ödendi olarak işaretlendi" },
  unpaidToast: { de: "Zahlung zurückgenommen", en: "Payment undone", ar: "تم إلغاء تسجيل الدفع", tr: "Ödeme geri alındı" },
  exists: { de: "Für diesen Auftrag gibt es schon eine Rechnung.", en: "This order already has an invoice.", ar: "يوجد لهذا الطلب فاتورة بالفعل.", tr: "Bu siparişin zaten bir faturası var." },
  mailFailed: { de: "Die E-Mail konnte nicht gesendet werden. Bitte später erneut versuchen.", en: "The email could not be sent. Please try again later.", ar: "تعذّر إرسال الرسالة. حاول لاحقاً.", tr: "E-posta gönderilemedi. Lütfen daha sonra tekrar deneyin." },
  failed: { de: "Das hat nicht geklappt. Bitte erneut versuchen.", en: "That didn’t work. Please try again.", ar: "لم تنجح العملية. حاول مرة أخرى.", tr: "Bu işe yaramadı. Lütfen tekrar deneyin." },
  loadFailed: { de: "Die Rechnungen konnten nicht geladen werden.", en: "The invoices could not be loaded.", ar: "تعذّر تحميل الفواتير.", tr: "Faturalar yüklenemedi." },
  popup: { de: "Bitte Pop-ups für diese Seite erlauben.", en: "Please allow pop-ups for this site.", ar: "يرجى السماح بالنوافذ المنبثقة لهذا الموقع.", tr: "Lütfen bu site için açılır pencerelere izin verin." },
  pendingSent: {
    de: "Zur Freigabe an den Inhaber gesendet. Erst nach der Freigabe wird es wirksam.",
    en: "Sent to the owner for approval. It takes effect only once approved.",
    ar: "أُرسل إلى المالك للموافقة. لن يُنفَّذ إلا بعد موافقته.",
    tr: "Onay için sahibine gönderildi. Ancak onaylandıktan sonra geçerli olur.",
  },
  pending: { de: "Wartet auf Freigabe", en: "Waiting for approval", ar: "بانتظار الموافقة", tr: "Onay bekliyor" },
  exportPending: {
    de: "Der Export für {month} wartet auf die Freigabe des Inhabers. Danach können Sie ihn unter „Freigaben“ herunterladen.",
    en: "The export for {month} is waiting for the owner's approval. Once approved, download it from Approvals.",
    ar: "تصدير شهر {month} بانتظار موافقة المالك. بعد الموافقة يمكنك تنزيله من صفحة «طلبات الموافقة».",
    tr: "{month} dışa aktarımı sahibin onayını bekliyor. Onaylandıktan sonra Onaylar sayfasından indirin.",
  },
});

interface ReadyOrder {
  id: string;
  reference: string;
  status: OrderStatus;
  contactName: string;
  company: string | null;
  totalGross: string;
}

interface RefundDue {
  id: string;
  reference: string;
  status: OrderStatus;
  contactName: string;
  company: string | null;
  refundDue: string;
}

interface InvoiceSettings {
  iban: string;
  vatId: string;
  taxNumber: string;
  paymentTermDays: number;
  keys: { iban: string; vatId: string; taxNumber: string; paymentTermDays: string };
  present: string[];
}

type Filter = "all" | "draft" | "sent" | "overdue" | "paid" | "cancelled";

const DOWNLOAD = "M12 3v12M7 10l5 5 5-5M5 21h14";

/** "Waiting for approval": an invoice or an order whose request is with the owner. */
function PendingChip({ label }: { label: string }) {
  return (
    <span style={{ display: "inline-flex", alignItems: "center", gap: 5, padding: "3px 8px", borderRadius: 999, background: "#fbf4e4", color: "#5c4a00", fontSize: 10.5, fontWeight: 650, whiteSpace: "nowrap" }}>
      <i style={{ display: "block", width: 6, height: 6, borderRadius: "50%", background: "#ffcb08" }} />
      {label}
    </span>
  );
}

const card: CSSProperties = { background: "#ffffff", border: "1px solid #e3e5de", borderRadius: 10, boxShadow: "0 12px 36px #202a2308" };
const eyebrow: CSSProperties = { fontSize: 10.5, fontWeight: 650, letterSpacing: "var(--a-ls-eye)", color: "#686c65" };
const rowBtn: CSSProperties = { minHeight: 32, padding: "0 11px", border: "1px solid #cfd3cb", borderRadius: 6, background: "#ffffff", color: "#252b28", fontSize: 11.5, fontWeight: 600 };
const outlineBtn: CSSProperties = { display: "inline-flex", alignItems: "center", gap: 8, flex: "none", whiteSpace: "nowrap", minHeight: 40, padding: "0 14px", border: "1px solid #cfd3cb", borderRadius: 6, background: "#ffffff", color: "#252b28", fontSize: 12, fontWeight: 600 };

export default function InvoicesPage() {
  return (
    <AdminShell view="invoices" wide>
      <Invoices />
    </AdminShell>
  );
}

function Invoices() {
  const { sdk, can } = useApi();
  const { locale } = useI18n();
  const tx = useText(TEXT);
  const st = useText(STATUS_TEXT);
  const toast = useToast();
  const download = useInvoiceExport();
  const router = useRouter();
  const client = useQueryClient();
  const loc = dateTag(locale);
  const canWrite = can("payments.write");

  const [filter, setFilter] = useState<Filter>("all");
  const [query, setQuery] = useState("");
  const [dateBy, setDateBy] = useState<"issued" | "due">("issued");
  const [range, setRange] = useState<DayRange>({ from: "", to: "" });
  const [busy, setBusy] = useState<string | null>(null);
  const [filesOf, setFilesOf] = useState<Invoice | null>(null);
  const [sending, setSending] = useState<Invoice | null>(null);

  const months = useMemo(() => {
    const now = new Date();
    return Array.from({ length: 18 }, (_, i) => {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      return { key: dayKey(d).slice(0, 7), label: d.toLocaleDateString(loc, { month: "long", year: "numeric" }) };
    });
  }, [loc]);
  const [month, setMonth] = useState(() => dayKey(new Date()).slice(0, 7));
  const [accountantFormat, setAccountantFormat] = useState<"xlsx" | "csv">("xlsx");
  const [exportBusy, setExportBusy] = useState(false);

  const list = useQuery({
    queryKey: ["invoices", "list"],
    queryFn: () => sdk.http.get<{ invoices: Invoice[] }>("/api/invoices"),
    refetchInterval: 30_000,
  });
  const ready = useQuery({
    queryKey: ["invoices", "ready"],
    queryFn: () => sdk.http.get<{ orders: ReadyOrder[] }>("/api/invoices/ready"),
    refetchInterval: 30_000,
  });
  const refunds = useQuery({
    queryKey: ["invoices", "refunds-due"],
    queryFn: () => sdk.http.get<{ orders: RefundDue[] }>("/api/invoices/refunds-due"),
    refetchInterval: 30_000,
  });
  const settings = useQuery({
    queryKey: ["invoices", "settings"],
    queryFn: () => sdk.http.get<InvoiceSettings>("/api/invoices/settings"),
  });
  // The caller's own approval requests: what is waiting, and exports already approved.
  const mine = useMyApprovals();

  // The sidebar badge (drafts, refunds) counts invoices too.
  const refresh = () => Promise.all([client.invalidateQueries({ queryKey: ["invoices"] }), client.invalidateQueries({ queryKey: ["admin", "counts"] })]);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const created = params.get("created");
    const pending = params.get("pending");
    if (!created && !pending) return;
    const failedFiles = Number(params.get("failedFiles") ?? 0);
    if (created) toast(failedFiles ? `${tx("created", { number: created })} · ${tx("failedFiles", { n: failedFiles })}` : tx("created", { number: created }));
    else toast(pending === "files" ? `${tx("pendingSent")} ${tx("pendingFiles")}` : tx("pendingSent"));
    window.history.replaceState(window.history.state, "", window.location.pathname);
    // Once, on arrival: the notice from the page that sent us here.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const failure = (error: unknown) => {
    if (error instanceof ApiError) {
      if (error.code === "CONFLICT") return tx("exists");
      if (error.code === "SERVICE_UNAVAILABLE") return tx("mailFailed");
      if (error.status === 422 && error.message) return error.message;
    }
    return tx("failed");
  };

  /** Runs one row's action with that row's buttons disabled until it answers. */
  const act = useMutation({
    mutationFn: async ({ id, run }: { id: string; run: () => Promise<string> }) => {
      setBusy(id);
      try {
        return await run();
      } finally {
        setBusy(null);
      }
    },
    onSuccess: (message) => {
      toast(message);
      void refresh();
    },
    onError: (error) => {
      toast(failure(error));
      void refresh();
    },
  });

  type MailAnswer = { invoice: Invoice; mail: { to: string; delivered: boolean; driver: string } };
  const mailToast = (answer: MailAnswer, key: "sentTo" | "remindedTo") =>
    answer.mail.driver === "log" ? tx("outbox", { email: answer.mail.to }) : tx(key, { email: answer.mail.to });

  const createInvoice = (orderId?: string) => router.push(`/${locale}${ADMIN_PATHS.invoices}/neu${orderId ? `?orderId=${orderId}` : ""}`);
  const send = (inv: Invoice, choice: SendChoice) =>
    act.mutate(
      { id: inv.id, run: async () => mailToast(await sdk.http.post<MailAnswer>(`/api/invoices/${inv.id}/send`, choice), "sentTo") },
      { onSuccess: () => setSending(null) },
    );
  // An invoice is not sent without its recipient's address; a draft gets it here first.
  const addAddress = (inv: Invoice) => {
    const typed = window.prompt(tx("addressAsk", { n: inv.number }), inv.customer.address ?? "");
    if (typed === null) return;
    if (typed.trim().length < 8) {
      toast(tx("addressShort"));
      return;
    }
    act.mutate({
      id: inv.id,
      run: async () => {
        await sdk.http.patch(`/api/invoices/${inv.id}/address`, { address: typed.trim() });
        return tx("addressSaved", { n: inv.number });
      },
    });
  };
  const cancelInvoice = (inv: Invoice) => {
    const sent = inv.status !== "draft";
    let reason: string | null = "";
    if (sent) {
      reason = window.prompt(tx("cancelSentAsk", { n: inv.number }), "");
      if (reason === null) return;
    } else if (!window.confirm(tx("cancelDraftAsk", { n: inv.number }))) return;
    act.mutate({
      id: inv.id,
      run: async () => {
        const answer = await sdk.http.patch<{ invoice?: Invoice } & ApprovalAnswer>(`/api/invoices/${inv.id}`, { status: "cancelled", ...(reason?.trim() ? { reason: reason.trim() } : {}) });
        void mine.refetch();
        if (answer.approval) return tx("pendingSent");
        const storno = answer.invoice?.details?.cancellation;
        return storno ? tx("stornoToast", { n: storno.number }) : tx("cancelledToast");
      },
    });
  };

  const openPdf = (inv: Invoice) => {
    const win = window.open(`/${locale}${ADMIN_PATHS.invoices}/${inv.id}/druck?print=1`, "_blank");
    if (!win) toast(tx("popup"));
  };
  const openOrder = (orderId: string) => router.push(`/${locale}${ADMIN_PATHS.orders}/${orderId}`);

  /**
   * The DATEV export. Exporting financial data waits for the owner when the
   * account says so: an export already approved for this month is downloaded
   * with its approval (once); otherwise the request is filed and the file is
   * downloaded from Approvals after the owner says yes.
   */
  const exportDatev = async () => {
    const monthLabel = months.find((m) => m.key === month)?.label ?? month;
    const filename = accountantFormat === "xlsx" ? `mon-accountant-${month}-${locale}.xlsx` : `EXTF_Buchungsstapel_${month}.csv`;
    const params = accountantFormat === "xlsx" ? { month, format: accountantFormat, lang: locale } : { month };
    const search = new URLSearchParams(params).toString();
    setExportBusy(true);
    try {
      const approved = (mine.data?.items ?? []).find(
        (item) => item.kind === "export.datev" && item.status === "approved" && !item.consumedAt && item.payload.month === month &&
          (item.payload.format ?? "csv") === accountantFormat && (accountantFormat === "csv" || item.payload.lang === locale) &&
          !item.payload.revenueAccount && !item.payload.consultant && !item.payload.client,
      );
      if (approved) {
        const done = await downloadFrom(sdk, `/api/invoices/export/datev?${search}&approvalId=${approved.id}`, filename);
        void mine.refetch();
        if (!done.ok) throw new Error(String(done.status));
        toast(tx("exported", { month: monthLabel }));
        return;
      }

      const asked = await sdk.http.post<{ required: boolean } & ApprovalAnswer>("/api/approvals/exports", { kind: "export.datev", params });
      if (asked.required) {
        void mine.refetch();
        toast(tx("exportPending", { month: monthLabel }));
        return;
      }

      const done = await downloadFrom(sdk, `/api/invoices/export/datev?${search}`, filename);
      if (!done.ok) throw new Error(String(done.status));
      toast(tx("exported", { month: monthLabel }));
    } catch {
      toast(tx("exportFailed"));
    } finally {
      setExportBusy(false);
    }
  };

  /** What of this screen is waiting for the owner: invoices to issue (by order) and changes (by invoice). */
  const waiting = useMemo(() => {
    const orders = new Set<string>();
    const invoices = new Set<string>();
    for (const item of mine.data?.items ?? []) {
      if (item.status !== "pending") continue;
      if (item.kind === "invoice.create" && typeof item.payload.orderId === "string") orders.add(item.payload.orderId);
      if (item.kind === "invoice.status" && typeof item.payload.invoiceId === "string") invoices.add(item.payload.invoiceId);
    }
    return { orders, invoices };
  }, [mine.data]);

  const view = useMemo(() => {
    const all = list.data?.invoices ?? [];
    const live = all.filter((inv) => inv.status !== "cancelled");
    const sum = (items: Invoice[]) => items.reduce((n, inv) => n + (Number.parseFloat(inv.totalGross) || 0), 0);
    // Unpaid and overdue count what is still owed, not the full total of a part-paid invoice.
    const owed = (items: Invoice[]) => items.reduce((n, inv) => n + (Number.parseFloat(inv.outstanding ?? inv.totalGross) || 0), 0);
    const thisMonth = dayKey(new Date()).slice(0, 7);
    const readyOrders = ready.data?.orders ?? [];

    const kpis = [
      { label: tx("kUnpaid"), value: money(owed(live.filter((inv) => inv.status !== "paid"))), fg: "#252b28" },
      { label: tx("kOverdue"), value: money(owed(live.filter((inv) => inv.status === "overdue"))), fg: "#b7122b" },
      { label: tx("kPaidMonth"), value: money(sum(live.filter((inv) => inv.status === "paid" && inv.paidAt && dayKey(new Date(inv.paidAt)).slice(0, 7) === thisMonth))), fg: "#3f705a" },
      { label: tx("kReady"), value: String(readyOrders.length), fg: "#252b28" },
      { label: tx("kDrafts"), value: String(live.filter((inv) => inv.status === "draft").length), fg: "#252b28" },
    ];

    const matching = all.filter(
      (inv) =>
        inDayRange(dateBy === "issued" ? inv.issueDate : inv.dueDate, range) &&
        matchesText(query, inv.number, inv.customer.name, inv.customer.company, inv.customer.email, inv.orderReference),
    );
    const tabs = (["all", "draft", "sent", "overdue", "paid", "cancelled"] as Filter[]).map((key) => ({
      key,
      label: key === "all" ? tx("all") : tx(`st_${key}`),
      n: key === "all" ? matching.length : matching.filter((inv) => inv.status === key).length,
    }));

    const rows = matching
      .filter((inv) => filter === "all" || inv.status === filter)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

    return { kpis, tabs, rows, ready: readyOrders };
  }, [list.data, ready.data, filter, tx, query, dateBy, range]);
  const page = useShowMore(view.rows, 100, `${filter}|${query}|${dateBy}|${range.from}|${range.to}`);

  const readyPage = useShowMore(view.ready, 8);
  const refundPage = useShowMore(refunds.data?.orders ?? [], 8);

  const data = settings.data;
  const mayEdit = canWrite && can("theme.write");
  const fields: { key: keyof InvoiceSettings["keys"]; label: string; value: string; ph: string }[] = data
    ? [
        { key: "iban", label: tx("iban"), value: data.iban, ph: "DE89 3704 0044 0532 0130 00" },
        { key: "vatId", label: tx("vatId"), value: data.vatId, ph: "DE123456789" },
        { key: "taxNumber", label: tx("taxNumber"), value: data.taxNumber, ph: "103/815/08150" },
        { key: "paymentTermDays", label: tx("terms"), value: String(data.paymentTermDays), ph: "14" },
      ]
    : [];
  const editable = (key: keyof InvoiceSettings["keys"]) => Boolean(data && mayEdit && data.present.includes(data.keys[key]));
  const missingSome = Boolean(data && fields.some((f) => !data.present.includes(data.keys[f.key])));

  const saveField = async (key: keyof InvoiceSettings["keys"], raw: string) => {
    if (!data || !editable(key)) return;
    const value = raw.trim();
    const current = key === "paymentTermDays" ? String(data.paymentTermDays) : data[key];
    if (value === current) return;
    if (key === "paymentTermDays" && (!/^\d{1,3}$/.test(value) || Number(value) > 365)) {
      toast(tx("badTerm"));
      return;
    }
    try {
      await sdk.http.patch(`/api/site/settings/${encodeURIComponent(data.keys[key])}`, { value });
      toast(tx("saved"));
      void client.invalidateQueries({ queryKey: ["invoices", "settings"] });
    } catch {
      toast(tx("failed"));
    }
  };

  const statusLabel = (inv: Invoice) =>
    tx(`st_${inv.status}`) + (inv.remindersSent && inv.status !== "paid" && inv.status !== "cancelled" ? ` · ${tx("reminders", { n: inv.remindersSent })}` : "");

  return (
    <section style={{ display: "flex", flexDirection: "column", gap: 18 }}>
      <div style={{ display: "flex", alignItems: "flex-end", justifyContent: "space-between", gap: 16, flexWrap: "wrap" }}>
        <div style={{ maxWidth: 640 }}>
          <h1 style={{ fontSize: 30, fontWeight: 600, letterSpacing: "var(--a-ls-h1)", lineHeight: 1.2 }}>{tx("title")}</h1>
          <p style={{ color: "#686c65", fontSize: 13, marginTop: 6 }}>{tx("sub")}</p>
        </div>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
          {canWrite ? <InvoiceImport onImported={() => void refresh()} /> : null}
          <ExportButton dataset="invoices" filters={filter === "all" ? {} : { status: filter }} title={filter === "all" ? tx("title") : `${tx("title")} · ${tx(`st_${filter}`)}`} fileName="invoices" />
          <select aria-label={tx("datevMonth")} value={month} onChange={(event) => setMonth(event.target.value)} className={styles.outline} style={{ ...outlineBtn, padding: "0 10px" }}>
            {months.map((m) => (
              <option key={m.key} value={m.key}>
                {m.label}
              </option>
            ))}
          </select>
          <select aria-label={tx("exportFormat")} value={accountantFormat} onChange={(event) => setAccountantFormat(event.target.value as "xlsx" | "csv")} className={styles.outline} style={{ ...outlineBtn, padding: "0 10px" }}>
            <option value="xlsx">{tx("exportXlsx")}</option>
            <option value="csv">{tx("exportCsv")}</option>
          </select>
          <button type="button" disabled={exportBusy} onClick={exportDatev} className={styles.outline} style={outlineBtn}>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d={DOWNLOAD} />
            </svg>
            {tx("datev")}
          </button>
          {canWrite ? (
            <button type="button" onClick={() => createInvoice()} className={styles.createPrimary} style={{ ...outlineBtn, border: "1px solid #d71635", background: "#d71635", color: "#ffffff" }}>
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" aria-hidden="true">
                <path d="M12 5v14M5 12h14" />
              </svg>
              {tx("newInvoice")}
            </button>
          ) : null}
        </div>
      </div>

      {list.isError ? <div role="alert" className="a-note is-error">{tx("loadFailed")}</div> : null}

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(180px,1fr))", gap: 12 }}>
        {view.kpis.map((k) => (
          <div key={k.label} style={{ ...card, padding: "16px 18px", display: "flex", flexDirection: "column", gap: 6 }}>
            <small style={{ fontSize: 11.5, color: "#686c65" }}>{k.label}</small>
            <b style={{ fontSize: 24, fontWeight: 650, letterSpacing: "var(--a-ls-h2)", color: k.fg, fontVariantNumeric: "tabular-nums" }}>
              <span dir="ltr">{list.isLoading ? "—" : k.value}</span>
            </b>
          </div>
        ))}
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(min(100%,340px),1fr))", gap: 16, alignItems: "start" }}>
        <div style={{ gridColumn: "1/-1" }}>
          <FilterBar>
            <FilterSelect label={tx("fStatus")} value={filter} onChange={setFilter} options={view.tabs.map((tab) => ({ value: tab.key, label: tab.label, count: tab.n }))} />
            <SearchField value={query} onChange={setQuery} placeholder={tx("fSearch")} />
            <FilterSelect
              label={tx("fDate")}
              value={dateBy}
              onChange={setDateBy}
              options={[
                { value: "issued", label: tx("fIssued") },
                { value: "due", label: tx("fDue") },
              ]}
            />
            <DateRangePicker value={range} onChange={setRange} future={dateBy === "due"} />
          </FilterBar>
        </div>

        <div style={{ ...card, gridColumn: "1/-1", overflow: "hidden" }}>
          <div className={styles.head} style={{ gap: 14, padding: "11px 20px", background: "#fafaf7", borderBottom: "1px solid #e3e5de", ...eyebrow }}>
            <span style={{ flex: "0 0 120px" }}>{tx("colNo")}</span>
            <span style={{ flex: "1 1 180px" }}>{tx("colCustomer")}</span>
            <span style={{ flex: "0 0 100px" }}>{tx("colDate")}</span>
            <span style={{ flex: "0 0 100px" }}>{tx("colDue")}</span>
            <span style={{ flex: "0 0 100px", textAlign: "end" }}>{tx("colAmount")}</span>
            <span style={{ flex: "0 0 140px" }} />
          </div>

          {list.isLoading
            ? [0, 1, 2, 3].map((i) => (
                <div key={i} style={{ padding: "16px 20px", borderBottom: "1px solid #eef0ea" }}>
                  <div className="a-skel" style={{ width: `${60 - i * 8}%` }} />
                </div>
              ))
            : null}

          {page.shown.map((inv) => {
            const [bg, fg] = INVOICE_COLOURS[inv.status];
            const held = waiting.invoices.has(inv.id);
            const disabled = busy === inv.id || !canWrite || held;
            return (
              <div key={inv.id} className={styles.row} style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "10px 14px", padding: "12px 20px", borderBottom: "1px solid #eef0ea" }}>
                <b dir="ltr" style={{ flex: "0 0 120px", fontSize: 12.5, fontWeight: 650, fontVariantNumeric: "tabular-nums", textAlign: "start", textDecoration: inv.status === "cancelled" ? "line-through" : undefined }}>
                  {inv.number}
                </b>
                <button
                  type="button"
                  onClick={() => openOrder(inv.orderId)}
                  style={{ flex: "1 1 180px", minWidth: 0, display: "flex", flexDirection: "column", alignItems: "flex-start", border: 0, background: "transparent", padding: 0, textAlign: "start" }}
                >
                  <span style={{ fontSize: 13, fontWeight: 600, color: "#252b28" }}>{inv.customer.company || inv.customer.name || "—"}</span>
                  <small dir="ltr" style={{ fontSize: 11.5, color: "#686c65" }}>
                    {inv.orderReference ?? ""}
                  </small>
                </button>
                <span style={{ flex: "0 0 100px", fontSize: 12.5, color: "#4a514d" }}>{formatDate(inv.issueDate, locale)}</span>
                <span style={{ flex: "0 0 100px", fontSize: 12.5, fontWeight: 550, color: inv.status === "overdue" ? "#b7122b" : "#4a514d" }}>{formatDate(inv.dueDate, locale)}</span>
                <span style={{ flex: "0 0 100px", textAlign: "end", fontSize: 13, fontWeight: 650, fontVariantNumeric: "tabular-nums", display: "flex", flexDirection: "column", alignItems: "flex-end", gap: 2 }}>
                  <span dir="ltr">{money(inv.totalGross)}</span>
                  {inv.outstanding !== undefined && Number(inv.outstanding) > 0 && Number(inv.outstanding) < Number(inv.totalGross) ? (
                    <small style={{ fontSize: 11, fontWeight: 550, color: "#b7122b" }}>
                      {tx("stillOpen", { v: money(inv.outstanding) })}
                    </small>
                  ) : null}
                </span>
                <span style={{ flex: "0 0 140px", display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 4 }}>
                  <span style={{ display: "inline-block", padding: "4px 9px", borderRadius: 999, background: bg, color: fg, fontSize: 11, fontWeight: 650, whiteSpace: "nowrap" }}>{statusLabel(inv)}</span>
                  {held ? <PendingChip label={tx("pending")} /> : null}
                  {inv.status === "draft" && !inv.customer.address?.trim() ? (
                    <span style={{ fontSize: 11, fontWeight: 650, color: "#b7122b" }}>{tx("noAddress")}</span>
                  ) : null}
                </span>
                <span style={{ flex: "1 1 220px", display: "flex", gap: 6, justifyContent: "flex-end", flexWrap: "wrap" }}>
                  <ExportMenu invoice={inv} onPrint={() => openPdf(inv)} />
                  <button type="button" onClick={() => setFilesOf(inv)} style={rowBtn}>
                    {tx("files")}
                    {inv.files?.length ? <span style={{ marginInlineStart: 6, padding: "1px 6px", borderRadius: 999, background: "#f1f2ee", fontSize: 10.5, fontVariantNumeric: "tabular-nums" }}>{inv.files.length}</span> : null}
                  </button>
                  {canWrite && inv.status === "draft" && !inv.customer.address?.trim() ? (
                    <button type="button" disabled={disabled} onClick={() => addAddress(inv)} style={{ ...rowBtn, borderColor: "#f3c7ce", color: "#b7122b" }}>
                      {tx("addAddress")}
                    </button>
                  ) : canWrite && inv.status === "draft" ? (
                    <button type="button" disabled={disabled} onClick={() => setSending(inv)} style={rowBtn}>
                      {tx("send")}
                    </button>
                  ) : null}
                  {/* Payments are booked on the order (its stages), reminders go out on their own. */}
                  {canWrite && inv.status !== "paid" && inv.status !== "cancelled" ? (
                    <button type="button" disabled={disabled} onClick={() => cancelInvoice(inv)} style={{ ...rowBtn, border: 0, background: "transparent", color: "#b7122b" }}>
                      {tx("cancelInv")}
                    </button>
                  ) : null}
                  {inv.details?.cancellation ? (
                    <button type="button" onClick={() => void download(inv, "pdf", "cancellation")} style={rowBtn}>
                      {tx("stornoPdf", { n: inv.details.cancellation.number })}
                    </button>
                  ) : null}
                </span>
              </div>
            );
          })}
          <ShowMoreButton list={page} />

          {!list.isLoading && view.rows.length === 0 ? <p style={{ padding: "40px 20px", textAlign: "center", color: "#686c65", fontSize: 13 }}>{tx((list.data?.invoices.length ?? 0) > 0 ? "fNone" : "none")}</p> : null}
        </div>

        {view.ready.length > 0 ? (
          <div style={{ ...card, overflow: "hidden" }}>
            <div style={{ padding: "14px 18px", borderBottom: "1px solid #eef0ea" }}>
              <b style={eyebrow}>{tx("readyTitle")}</b>
              <p style={{ fontSize: 12, color: "#686c65", marginTop: 3 }}>{tx("readySub")}</p>
            </div>
            {readyPage.shown.map((order) => (
              <div key={order.id} style={{ display: "flex", alignItems: "center", gap: 12, padding: "11px 18px", borderBottom: "1px solid #eef0ea" }}>
                <span style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column" }}>
                  <span style={{ fontSize: 13, fontWeight: 600 }}>{order.company || order.contactName || "—"}</span>
                  <small style={{ fontSize: 11.5, color: "#686c65" }}>
                    <bdi dir="ltr">{order.reference}</bdi> · {st(order.status)}
                  </small>
                </span>
                <b style={{ fontSize: 13, fontWeight: 650, fontVariantNumeric: "tabular-nums" }}>
                  <span dir="ltr">{money(order.totalGross)}</span>
                </b>
                {waiting.orders.has(order.id) ? (
                  <PendingChip label={tx("pending")} />
                ) : canWrite ? (
                  <button
                    type="button"
                    onClick={() => createInvoice(order.id)}
                    className={styles.create}
                    style={{ minHeight: 32, padding: "0 11px", border: "1px solid #d71635", borderRadius: 6, background: "#ffffff", color: "#b7122b", fontSize: 11.5, fontWeight: 600, whiteSpace: "nowrap" }}
                  >
                    {tx("create")}
                  </button>
                ) : null}
              </div>
            ))}
            <ShowMoreButton list={readyPage} />
          </div>
        ) : null}

        {refunds.data?.orders.length ? (
          <div style={{ ...card, overflow: "hidden" }} data-testid="refunds-due">
            <div style={{ padding: "14px 18px", borderBottom: "1px solid #eef0ea" }}>
              <b style={{ ...eyebrow, color: "#b7122b" }}>{tx("refundTitle")}</b>
              <p style={{ fontSize: 12, color: "#686c65", marginTop: 3, lineHeight: 1.45 }}>{tx("refundSub")}</p>
            </div>
            {refundPage.shown.map((order) => (
              <div key={order.id} style={{ display: "flex", alignItems: "center", gap: 12, padding: "11px 18px", borderBottom: "1px solid #eef0ea" }}>
                <span style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column" }}>
                  <span style={{ fontSize: 13, fontWeight: 600 }}>{order.company || order.contactName || "—"}</span>
                  <small style={{ fontSize: 11.5, color: "#686c65" }}>
                    <bdi dir="ltr">{order.reference}</bdi> · {st(order.status)}
                  </small>
                </span>
                <b style={{ fontSize: 13, fontWeight: 650, color: "#b7122b", fontVariantNumeric: "tabular-nums" }}>
                  <span dir="ltr">{money(order.refundDue)}</span>
                </b>
                <button
                  type="button"
                  onClick={() => openOrder(order.id)}
                  style={{ minHeight: 32, padding: "0 11px", border: "1px solid #cfd3cb", borderRadius: 6, background: "#ffffff", color: "#252b28", fontSize: 11.5, fontWeight: 600, whiteSpace: "nowrap" }}
                >
                  {tx("refundOpen")}
                </button>
              </div>
            ))}
            <ShowMoreButton list={refundPage} />
          </div>
        ) : null}

        <div style={{ ...card, padding: "16px 18px", display: "flex", flexDirection: "column", gap: 12 }}>
          <b style={eyebrow}>{tx("details")}</b>
          {settings.isLoading ? <div className="a-skel" style={{ height: 40 }} /> : null}
          {fields.map((field) => (
            <label key={field.key} style={{ display: "flex", flexDirection: "column", gap: 5, fontSize: 11.5, color: "#686c65" }}>
              {field.label}
              <input
                key={`${field.key}:${field.value}`}
                dir="ltr"
                defaultValue={field.value}
                placeholder={field.ph}
                readOnly={!editable(field.key)}
                inputMode={field.key === "paymentTermDays" ? "numeric" : undefined}
                onBlur={(event) => void saveField(field.key, event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter") (event.target as HTMLInputElement).blur();
                }}
                className={styles.field}
                style={{ width: "100%", height: 40, padding: "0 12px", border: "1px solid #cfd3cb", borderRadius: 6, background: "#ffffff", fontSize: 13, color: "#252b28", textAlign: "start" }}
              />
            </label>
          ))}
          {data && !data.vatId && !data.taxNumber ? <p style={{ fontSize: 11.5, color: "#b7122b" }}>{tx("needTax")}</p> : null}
          {missingSome ? <p style={{ fontSize: 11.5, color: "#686c65", lineHeight: 1.45 }}>{tx("fromSettings")}</p> : null}
        </div>
      </div>

      {filesOf ? <FilesDialog invoice={filesOf} canWrite={canWrite && filesOf.status !== "cancelled"} onClose={() => setFilesOf(null)} onChanged={() => void refresh()} /> : null}
      {sending ? <SendDialog invoice={sending} busy={busy === sending.id} onClose={() => setSending(null)} onSend={(choice) => send(sending, choice)} /> : null}
    </section>
  );
}
