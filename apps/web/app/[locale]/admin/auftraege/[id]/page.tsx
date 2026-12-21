"use client";

import { useIsMutating, useMutation, useQuery, useQueryClient, type UseQueryResult } from "@tanstack/react-query";
import { apiMessage } from "@/lib/api-messages";
import { useParams, useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";

import { AdminShell, useToast } from "@/app/components/admin/AdminShell";
import { BookingInfo } from "@/app/components/admin/orders/BookingInfo";
import { teamLabel, useFleet, vehicleLabel } from "@/app/components/admin/orders/fleet";
import styles from "@/app/components/admin/orders/orders.module.css";
import { PricePanel, type LineSave } from "@/app/components/admin/orders/PricePanel";
import { OrderRecords } from "@/app/components/admin/orders/OrderRecords";
import { JobDayPanel } from "@/app/components/admin/orders/JobDayPanel";
import { WithdrawalBanner } from "@/app/components/admin/orders/WithdrawalBanner";
import { PaymentsPanel } from "@/app/components/admin/orders/PaymentsPanel";
import { BundlePanel } from "@/app/components/admin/orders/BundlePanel";
import { StageDialog, type StageKind, type StageResult } from "@/app/components/admin/orders/StageDialog";
import type { Invoice, OrderDetail } from "@/app/components/admin/orders/types";
import { SERVICE_COLOURS, SERVICE_TEXT, STATUS_TEXT, dateTag, money, type OrderStatus } from "@/lib/admin/format";
import { ADMIN_PATHS } from "@/lib/admin/nav";
import { defineText, useText } from "@/lib/admin/text";
import { useDocumentExport } from "@/lib/admin/document-export";
import { ApiError, useApi } from "@/lib/api";
import { LOCALE_META } from "@/lib/i18n/config";
import { useI18n } from "@/lib/i18n/provider";
import { useRealtimeEvent } from "@/lib/useRealtime";
import { useSiteSettings } from "@/lib/site/useSiteSettings";

/**
 * One order, as a full page (the prototype's order detail): the customer's
 * date-change request, who and what, the status, the PDF and the quote
 * email; every booking answer with what is missing; and in the sidebar the
 * team and vehicle, the price lines, the invoice and the internal notes.
 * Everything saves as soon as it changes.
 */

const TEXT = defineText({
  backOrders: { de: "Alle Aufträge", en: "All orders", ar: "كل الطلبات", tr: "Tüm siparişler" },
  order: { de: "AUFTRAG", en: "ORDER", ar: "الطلب", tr: "SİPARİŞ" },
  private: { de: "Privatkunde", en: "Private customer", ar: "زبون فرد", tr: "Bireysel müşteri" },
  business: { de: "Geschäftskunde", en: "Business", ar: "شركة", tr: "Kurumsal" },
  billTo: { de: "Rechnung an", en: "Invoice to", ar: "الفاتورة إلى", tr: "Fatura" },
  status: { de: "Status", en: "Status", ar: "الحالة", tr: "Durum" },
  pdf: { de: "Angebot (PDF)", en: "Quote (PDF)", ar: "عرض السعر (PDF)", tr: "Teklif (PDF)" },
  pdfConfirmed: { de: "Auftragsbestätigung (PDF)", en: "Order confirmation (PDF)", ar: "تأكيد الطلب (PDF)", tr: "Sipariş onayı (PDF)" },
  pdfCancelled: { de: "Stornobestätigung (PDF)", en: "Cancellation (PDF)", ar: "تأكيد الإلغاء (PDF)", tr: "İptal onayı (PDF)" },
  sendQuote: { de: "Angebot senden", en: "Send quote", ar: "إرسال عرض السعر", tr: "Teklif gönder" },
  sendConfirmation: { de: "Bestätigung erneut senden", en: "Send confirmation again", ar: "إعادة إرسال التأكيد", tr: "Onayı tekrar gönder" },
  assign: { de: "Team & Fahrzeug", en: "Team & vehicle", ar: "الفريق والسيارة", tr: "Ekip ve araç" },
  team: { de: "Team", en: "Team", ar: "الفريق", tr: "Ekip" },
  vehicle: { de: "Fahrzeug", en: "Vehicle", ar: "السيارة", tr: "Araç" },
  unassigned: { de: "Nicht zugewiesen", en: "Not assigned", ar: "غير معيّن", tr: "Atanmadı" },
  notes: { de: "Interne Notizen", en: "Internal notes", ar: "ملاحظات داخلية", tr: "Dahili notlar" },
  notesPh: { de: "Nur Ihr Team sieht diese Notizen.", en: "Only your team sees these notes.", ar: "لا يرى هذه الملاحظات إلا فريقك.", tr: "Bu notları yalnızca ekibiniz görür." },
  records: { de: "Notizen & Dateien", en: "Notes & files", ar: "الملاحظات والملفات", tr: "Notlar ve dosyalar" },
  rqTitle: { de: "Der Kunde wünscht einen neuen Termin", en: "The customer asked for a new date", ar: "طلب الزبون موعداً جديداً", tr: "Müşteri yeni bir tarih istedi" },
  rqText: { de: "Neuer Termin: {d}", en: "New date: {d}", ar: "الموعد الجديد: {d}", tr: "Yeni tarih: {d}" },
  rqOk: { de: "Annehmen", en: "Approve", ar: "موافقة", tr: "Onayla" },
  rqNo: { de: "Ablehnen", en: "Decline", ar: "رفض", tr: "Reddet" },
  rqOkNote: { de: "Termin auf Wunsch des Kunden auf {d} verschoben", en: "Date moved to {d} at the customer’s request", ar: "نُقل الموعد إلى {d} بطلب من الزبون", tr: "Tarih müşterinin isteğiyle {d} olarak değiştirildi" },
  rqOkT: {
    de: "Neuer Termin angenommen. Der Kunde sieht ihn in seinem Konto.",
    en: "New date approved. The customer sees it in their account.",
    ar: "تمت الموافقة على الموعد الجديد، والزبون يراه في حسابه.",
    tr: "Yeni tarih onaylandı. Müşteri bunu hesabında görür.",
  },
  rqNoT: {
    de: "Anfrage abgelehnt. Der Kunde sieht das in seinem Konto.",
    en: "Request declined. The customer sees it in their account.",
    ar: "تم رفض الطلب، والزبون يرى ذلك في حسابه.",
    tr: "Talep reddedildi. Müşteri bunu hesabında görür.",
  },
  quoteToast: { de: "Das Angebot wurde an den Kunden gesendet.", en: "The quote was emailed to the customer.", ar: "أُرسل عرض السعر إلى الزبون بالبريد الإلكتروني.", tr: "Teklif müşteriye e-postayla gönderildi." },
  quoteFailed: { de: "Das Angebot konnte nicht gesendet werden.", en: "The quote could not be sent.", ar: "تعذّر إرسال عرض السعر.", tr: "Teklif gönderilemedi." },
  saveAll: { de: "Speichern", en: "Save", ar: "حفظ", tr: "Kaydet" },
  saving: { de: "Wird gespeichert …", en: "Saving …", ar: "جارٍ الحفظ…", tr: "Kaydediliyor …" },
  savedAt: { de: "Gespeichert · {t}", en: "Saved · {t}", ar: "محفوظ · {t}", tr: "Kaydedildi · {t}" },
  savedAll: {
    de: "Alle Änderungen sind gespeichert. Der Kunde sieht sie in seinem Konto.",
    en: "All changes are saved. The customer sees them in their account.",
    ar: "تم حفظ كل التغييرات، والزبون يراها في حسابه.",
    tr: "Tüm değişiklikler kaydedildi. Müşteri bunları hesabında görür.",
  },
  st_deposit: { de: "Anzahlung erhalten", en: "Deposit received", ar: "وصلت الدفعة الأولى", tr: "Ön ödeme alındı" },
  st_paid: { de: "Vollständig bezahlt", en: "Paid in full", ar: "مدفوع بالكامل", tr: "Tamamı ödendi" },
  payStepFirst: { de: "Bitte zuerst bestätigen.", en: "Please confirm the order first.", ar: "أكّد الطلب أولاً.", tr: "Lütfen önce siparişi onaylayın." },
  payBooked: { de: "Zahlung verbucht. Der Kunde bekommt eine Zahlungsbestätigung.", en: "Payment booked. The customer gets a receipt.", ar: "تم تسجيل الدفعة، وسيصل إلى الزبون إيصال.", tr: "Ödeme kaydedildi. Müşteri makbuz alır." },
  payRequested: { de: "Zur Freigabe an den Inhaber gesendet.", en: "Sent to the owner for approval.", ar: "أُرسلت إلى المالك للموافقة.", tr: "Onay için sahibine gönderildi." },
  statusToast: {
    de: "Status geändert. Der Kunde sieht ihn in seinem Konto.",
    en: "Status changed. The customer sees it in their account.",
    ar: "تم تغيير الحالة، والزبون يراها في حسابه.",
    tr: "Durum değişti. Müşteri bunu hesabında görür.",
  },
  doneEarly: { de: "Der Termin ist erst am {d}.", en: "The job is only on {d}.", ar: "موعد التنفيذ لم يحن بعد ({d}).", tr: "İş tarihi henüz gelmedi ({d})." },
  doneNoTeam: { de: "Kein Team ist zugewiesen.", en: "No team is assigned.", ar: "لا يوجد فريق مُسند.", tr: "Atanmış bir ekip yok." },
  doneTeamOpen: { de: "Das Team hat den Auftrag noch nicht angenommen.", en: "The team has not accepted the job yet.", ar: "لم يقبل الفريق المهمة بعد.", tr: "Ekip işi henüz kabul etmedi." },
  doneUnsigned: { de: "Der Kunde hat die Abnahme noch nicht unterschrieben (Team-Portal).", en: "The customer has not signed the handover yet (crew portal).", ar: "لم يوقّع الزبون على الاستلام بعد (بوابة الفريق).", tr: "Müşteri teslimi henüz imzalamadı (ekip portalı)." },
  cancelFeeInvalid: { de: "Bitte einen Betrag wie 50 oder 50.00 eingeben.", en: "Enter an amount such as 50 or 50.00.", ar: "أدخل مبلغاً مثل 50 أو 50.00.", tr: "50 veya 50.00 gibi bir tutar girin." },
  saveFailed: { de: "Speichern fehlgeschlagen. Bitte erneut versuchen.", en: "Could not save. Please try again.", ar: "تعذّر الحفظ. حاول مرة أخرى.", tr: "Kaydedilemedi. Lütfen tekrar deneyin." },
  popup: {
    de: "Erlauben Sie Pop-ups, um das PDF herunterzuladen.",
    en: "Allow pop-ups to download the PDF.",
    ar: "اسمح بالنوافذ المنبثقة لتنزيل ملف PDF.",
    tr: "PDF'i indirmek için açılır pencerelere izin verin.",
  },
  notFound: { de: "Dieser Auftrag wurde nicht gefunden.", en: "This order could not be found.", ar: "لم يُعثر على هذا الطلب.", tr: "Bu sipariş bulunamadı." },
  loadFailed: {
    de: "Der Auftrag konnte gerade nicht geladen werden. Bitte versuchen Sie es gleich noch einmal.",
    en: "The order could not be loaded just now. Please try again in a moment.",
    ar: "تعذّر تحميل الطلب الآن. حاول مرة أخرى بعد قليل.",
    tr: "Sipariş şu anda yüklenemedi. Lütfen birazdan tekrar deneyin.",
  },
  retry: { de: "Erneut laden", en: "Reload", ar: "إعادة التحميل", tr: "Yeniden yükle" },
  // The invoice card
  invoice: { de: "Rechnung", en: "Invoice", ar: "الفاتورة", tr: "Fatura" },
  invoiceError: { de: "Der Rechnungsstatus konnte nicht geladen werden.", en: "Could not load the invoice status.", ar: "تعذّر تحميل حالة الفاتورة.", tr: "Fatura durumu yüklenemedi." },
  iv_cancelled: { de: "Storniert", en: "Cancelled", ar: "ملغاة", tr: "İptal edildi" },
  noInvoice: { de: "Noch keine Rechnung.", en: "No invoice yet.", ar: "لا توجد فاتورة بعد.", tr: "Henüz fatura yok." },
  createInvoice: { de: "Rechnung erstellen", en: "Create invoice", ar: "إنشاء فاتورة", tr: "Fatura oluştur" },
  invoiceNotYet: { de: "Eine Rechnung ist erst möglich, wenn der Auftrag erledigt ist oder eine Zahlung erfasst wurde.", en: "An invoice is possible once the order is completed or a payment has been recorded.", ar: "لا يمكن إنشاء فاتورة قبل إنجاز الطلب أو تسجيل دفعة عليه.", tr: "Fatura, sipariş tamamlandığında veya ödeme kaydedildiğinde oluşturulabilir." },
  invoiceOpen: { de: "In Rechnungen öffnen", en: "Open in Invoices", ar: "فتح في الفواتير", tr: "Faturalarda aç" },
  invoiceDue: { de: "fällig {d}", en: "due {d}", ar: "تستحق في {d}", tr: "vade {d}" },
  iv_draft: { de: "Entwurf", en: "Draft", ar: "مسودة", tr: "Taslak" },
  iv_sent: { de: "Versendet", en: "Sent", ar: "مرسلة", tr: "Gönderildi" },
  iv_overdue: { de: "Überfällig", en: "Overdue", ar: "متأخرة", tr: "Gecikmiş" },
  iv_paid: { de: "Bezahlt", en: "Paid", ar: "مدفوعة", tr: "Ödendi" },
  // The printed page
  aFrom: { de: "Auszug", en: "Pickup", ar: "عنوان الاستلام", tr: "Alış" },
  aTo: { de: "Einzug", en: "Delivery", ar: "عنوان التسليم", tr: "Teslim" },
  aService: { de: "Einsatzadresse", en: "Service address", ar: "عنوان الخدمة", tr: "Hizmet adresi" },
  // Service area and routing
  routing: { de: "Gebiet & Zuweisung", en: "Area & assignment", ar: "المنطقة والإسناد", tr: "Bölge ve atama" },
  noArea: { de: "Außerhalb der Servicegebiete", en: "Outside the service zones", ar: "خارج مناطق الخدمة", tr: "Hizmet bölgeleri dışında" },
  history: { de: "VERLAUF", en: "HISTORY", ar: "سجل الإسناد", tr: "GEÇMİŞ" },
  noHistory: { de: "Noch keinem Team zugewiesen.", en: "Not assigned to a team yet.", ar: "لم يُسند إلى أي فريق بعد.", tr: "Henüz bir ekibe atanmadı." },
  // {team} is the team's own name ("Team B"), so the text does not add "Team".
  autoTo: { de: "Bei der Buchung automatisch zugewiesen: {team}", en: "Assigned automatically at booking: {team}", ar: "أُسند تلقائياً عند الحجز إلى: {team}", tr: "Rezervasyonda otomatik atandı: {team}" },
  autoNone: { de: "Bei der Buchung kein Team gefunden (kein Team für dieses Gebiet)", en: "No team at booking (the area has no team)", ar: "لم يُعثر على فريق عند الحجز (لا يوجد فريق لهذه المنطقة)", tr: "Rezervasyonda ekip bulunamadı (bölgenin ekibi yok)" },
  byTo: { de: "{who} hat Team {team} zugewiesen", en: "{who} assigned team {team}", ar: "أسند {who} الطلب إلى الفريق {team}", tr: "{who}, {team} ekibini atadı" },
  byNone: { de: "{who} hat das Team entfernt", en: "{who} removed the team", ar: "أزال {who} الفريق", tr: "{who} ekibi kaldırdı" },
  offerHistory: { de: "Antworten der Teams", en: "Team responses", ar: "ردود الفرق", tr: "Ekip yanıtları" },
  offer_pending: { de: "Wartet", en: "Pending", ar: "بانتظار الرد", tr: "Bekliyor" },
  offer_accepted: { de: "Angenommen", en: "Accepted", ar: "مقبول", tr: "Kabul edildi" },
  offer_rejected: { de: "Abgelehnt", en: "Rejected", ar: "مرفوض", tr: "Reddedildi" },
  offer_withdrawn: { de: "Zurückgezogen", en: "Withdrawn", ar: "أُلغي العرض", tr: "Geri çekildi" },
});

/** The status select's colours, per status (the prototype's `stv`). */
const STATUS_STYLE: Record<OrderStatus, { bg: string; fg: string; border: string }> = {
  quoted: { bg: "#fbf4e4", fg: "#5c4a00", border: "#ecd9a0" },
  confirmed: { bg: "#edf5ed", fg: "#3f705a", border: "#c9dfcd" },
  completed: { bg: "#f5f5f0", fg: "#252b28", border: "#e3e5de" },
  cancelled: { bg: "#fff6f6", fg: "#b7122b", border: "#f1c9cf" },
};

/** Which statuses each can move to — the API's state machine, so the select offers nothing it refuses. */
const NEXT: Record<OrderStatus, OrderStatus[]> = {
  quoted: ["confirmed", "cancelled"],
  confirmed: ["completed", "cancelled"],
  completed: [],
  cancelled: [],
};

/**
 * The stages the office walks an order through. "Anzahlung erhalten" and
 * "Vollständig bezahlt" are not statuses of their own: choosing one books the
 * payment (with a receipt to the customer), and the stage is read back off
 * what the order has been paid.
 */
type Stage = OrderStatus | "deposit" | "paid";
const STAGES: Stage[] = ["quoted", "confirmed", "deposit", "paid", "completed", "cancelled"];
const PAY_STYLE = { bg: "#eaf4ee", fg: "#2f5e47", border: "#bfdcc9" };

function stageOf(order: { status: OrderStatus; paidAmount: string; depositAmount: string; totalGross: string }): Stage {
  if (order.status !== "confirmed") return order.status;
  const paid = Number(order.paidAmount) || 0;
  if (paid > 0 && paid + 0.004 >= (Number(order.totalGross) || 0)) return "paid";
  const deposit = Number(order.depositAmount) || 0;
  if (deposit > 0 && paid + 0.004 >= deposit) return "deposit";
  return "confirmed";
}

const INVOICE_PILL: Record<string, { bg: string; fg: string }> = {
  cancelled: { bg: "#fff1f3", fg: "#b7122b" },
  draft: { bg: "#f5f5f0", fg: "#4a514d" },
  sent: { bg: "#eef3fb", fg: "#2d5a8c" },
  overdue: { bg: "#fff1f3", fg: "#b7122b" },
  paid: { bg: "#edf5ed", fg: "#3f705a" },
};

const card = { background: "#ffffff", border: "1px solid #e3e5de", borderRadius: 12, boxShadow: "0 12px 36px #202a2308" } as const;
const selectStyle = { height: 41, padding: "0 10px", border: "1px solid #cfd3cb", borderRadius: 6, background: "#ffffff", color: "#252b28", fontSize: 13 } as const;

export default function OrderDetailPage() {
  const params = useParams<{ id: string }>();
  const id = params.id;
  const { sdk } = useApi();
  const cache = useQueryClient();
  useRealtimeEvent<{ id: string }>("order.team_offer_decided", ({ payload }) => {
    if (payload.id === id) void cache.invalidateQueries({ queryKey: ["admin", "orders", "detail", id] });
  });

  const detail = useQuery({
    queryKey: ["admin", "orders", "detail", id],
    queryFn: () => sdk.http.get<OrderDetail>(`/api/orders/${id}`),
    refetchInterval: 30_000,
  });

  return (
    <AdminShell view="orders" {...(detail.data ? { crumb: detail.data.reference } : {})}>
      <Detail id={id} detail={detail} />
    </AdminShell>
  );
}

function Detail({ id, detail }: { id: string; detail: UseQueryResult<OrderDetail> }) {
  const { sdk, can } = useApi();
  const { locale, t } = useI18n();
  const tx = useText(TEXT);
  const sx = useText(SERVICE_TEXT);
  const st = useText(STATUS_TEXT);
  const toast = useToast();
  const documentExport = useDocumentExport();
  const router = useRouter();
  const queryClient = useQueryClient();
  const fleet = useFleet();
  const site = useSiteSettings();
  const { cancellation } = site;
  const rtl = LOCALE_META[locale].dir === "rtl";
  const loc = dateTag(locale);
  const listHref = `/${locale}${ADMIN_PATHS.orders}`;

  const order = detail.data;
  const canWrite = can("orders.write");
  // The server invoices completed jobs, jobs with payments and cancellation fees.
  const invoiceable = order?.status === "completed"
    || (order?.status === "confirmed" && Number(order.paidAmount) > 0)
    || (order?.status === "cancelled" && Number(order.cancellationFee) > 0);
  const canAssign = can("orders.assign");
  const canCancel = can("orders.cancel");

  // Esc goes back to the list, as it closes the order in the prototype.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (event.key !== "Escape" || target?.closest("input, textarea, select")) return;
      // An open dialog takes Esc for itself.
      if (document.querySelector('[role="dialog"], [aria-modal="true"]')) return;
      router.push(listHref);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [router, listHref]);

  const put = (next: OrderDetail) => {
    queryClient.setQueryData(["admin", "orders", "detail", id], next);
    void queryClient.invalidateQueries({ queryKey: ["admin", "orders", "list"] });
    void queryClient.invalidateQueries({ queryKey: ["admin", "orders", "calendar"] });
    void queryClient.invalidateQueries({ queryKey: ["admin", "counts"] });
  };
  const failed = (error: unknown) => toast(apiMessage(error, locale, tx("saveFailed")));

  const [savedAt, setSavedAt] = useState<Date | null>(null);
  const patch = useMutation({
    mutationFn: (body: Record<string, unknown>) => sdk.http.patch<OrderDetail>(`/api/orders/${id}`, body),
    onSuccess: (next, body) => {
      put(next);
      if (body.lines) void queryClient.invalidateQueries({ queryKey: ["admin", "orders", "invoice", id] });
      setSavedAt(new Date());
    },
    onError: failed,
  });
  const pendingSaves = useIsMutating();

  const cancelOrder = useMutation({
    mutationFn: (fee: string | undefined) => sdk.http.post(`/api/orders/${id}/cancel`, fee ? { fee } : {}),
    onSuccess: async () => {
      toast(tx("statusToast"));
      await detail.refetch();
      void queryClient.invalidateQueries({ queryKey: ["admin", "orders", "invoice", id] });
      void queryClient.invalidateQueries({ queryKey: ["admin", "orders", "list"] });
      void queryClient.invalidateQueries({ queryKey: ["admin", "counts"] });
    },
    onError: failed,
  });

  const changeStatus = useMutation({
    mutationFn: (input: { status: OrderStatus; completedOn?: string }) => sdk.http.patch(`/api/orders/${id}/status`, input),
    onSuccess: async () => {
      toast(tx("statusToast"));
      await detail.refetch();
      void queryClient.invalidateQueries({ queryKey: ["admin", "orders", "invoice", id] });
      void queryClient.invalidateQueries({ queryKey: ["admin", "orders", "list"] });
      void queryClient.invalidateQueries({ queryKey: ["admin", "counts"] });
    },
    onError: failed,
  });

  const bookPayment = useMutation({
    mutationFn: (input: { path: string; body: Record<string, string> }) => sdk.http.post<{ approval?: unknown; approvals?: unknown }>(input.path, input.body),
    onSuccess: async (result) => {
      toast(result.approval || result.approvals ? tx("payRequested") : tx("payBooked"));
      await detail.refetch();
      void queryClient.invalidateQueries({ queryKey: ["admin", "orders", "payments", id] });
      void queryClient.invalidateQueries({ queryKey: ["admin", "orders", "invoice", id] });
      void queryClient.invalidateQueries({ queryKey: ["admin", "orders", "list"] });
    },
    onError: failed,
  });

  const sendQuote = useMutation({
    mutationFn: () => sdk.http.post<OrderDetail>(`/api/orders/${id}/send-quote`, {}),
    onSuccess: (next) => {
      put(next);
      toast(tx("quoteToast"));
    },
    onError: (error) => toast(error instanceof ApiError && error.status < 500 ? error.message : tx("quoteFailed")),
  });

  const decide = useMutation({
    mutationFn: ({ requestId, approve, note }: { requestId: string; approve: boolean; note?: string }) =>
      sdk.http.post<OrderDetail>(`/api/orders/${id}/date-change/${requestId}/${approve ? "approve" : "decline"}`, note ? { note } : {}),
    onSuccess: (next, vars) => {
      put(next);
      toast(tx(vars.approve ? "rqOkT" : "rqNoT"));
    },
    onError: failed,
  });

  // The invoice belongs to the invoices screen; this card only reads and creates it.
  const invoices = useQuery({
    queryKey: ["admin", "orders", "invoice", id],
    queryFn: () =>
      sdk.http
        .get<{ invoices: Invoice[] }>("/api/invoices", { orderId: id })
        .then((r) => r.invoices ?? []),
    refetchInterval: 30_000,
    enabled: !!order,
  });
  const [notes, setNotes] = useState("");
  // The last price save, so "Send quote" waits for lines typed a moment ago.
  const lastSave = useRef<Promise<boolean>>(Promise.resolve(true));
  const [dialog, setDialog] = useState<StageKind | null>(null);
  const [saving, setSaving] = useState(false);
  useEffect(() => setNotes(order?.internalNotes ?? ""), [order?.internalNotes]);

  if (detail.isLoading) {
    return (
      <section style={{ display: "flex", flexDirection: "column", gap: 18 }}>
        <div className="a-skel" style={{ height: 20, width: 120 }} />
        <div className="a-skel" style={{ height: 70 }} />
        <div className="a-skel" style={{ height: 420 }} />
      </section>
    );
  }

  if (!order) {
    // "Not found" only when the API said so: a server that is down or erroring must not
    // tell the office that an order which exists is gone.
    const missing = detail.error instanceof ApiError && (detail.error.status === 404 || detail.error.status === 422);
    return (
      <section style={{ display: "flex", flexDirection: "column", gap: 18 }}>
        <BackLink label={tx("backOrders")} rtl={rtl} onClick={() => router.push(listHref)} />
        <div className="a-note is-error" role="alert" style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
          <span>{missing ? tx("notFound") : tx("loadFailed")}</span>
          {missing ? null : (
            <button type="button" className="a-link-btn" onClick={() => void detail.refetch()}>
              {tx("retry")}
            </button>
          )}
        </div>
      </section>
    );
  }

  const serviceName = (key: string) => (key in SERVICE_TEXT ? sx(key as keyof typeof SERVICE_TEXT) : key);
  // The year only when it is not this year: a request in December for February must say which February.
  const longDate = (day: string) =>
    new Date(`${day}T12:00:00`).toLocaleDateString(loc, { weekday: "long", day: "numeric", month: "long", ...(day.slice(0, 4) !== String(new Date().getFullYear()) ? { year: "numeric" } : {}) });
  const created = new Date(order.createdAt).toLocaleString(loc, { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
  const stage = stageOf(order);
  const sStyle = stage === "deposit" || stage === "paid" ? PAY_STYLE : STATUS_STYLE[order.status];
  const cents = (value: string | number | null | undefined) => Math.round((Number(value) || 0) * 100);
  const payPreference = order.answers?.["pay.method"]?.value ?? "";
  const payMethod = /Zahlungswunsch:\s*bar/i.test(order.notes ?? "") || payPreference === "cash" ? "cash" : payPreference === "online" ? "card" : "bank_transfer";
  const depositOpen = Math.max(cents(order.depositAmount) - cents(order.paidAmount), 0);
  const balanceOpen = Math.max(cents(order.totalGross) - cents(order.paidAmount), 0);
  /** Which stages the select offers from here. */
  const reachable = (next: Stage): boolean => {
    if (next === stage) return true;
    // Booking a payment needs the payments right (an operator changes status, not money).
    if ((next === "deposit" || next === "paid") && !can("payments.write")) return false;
    if (next === "deposit") return order.status === "confirmed" && cents(order.depositAmount) > 0 && depositOpen > 0;
    if (next === "paid") return order.status === "confirmed" && balanceOpen > 0;
    if (next === "cancelled" && !canCancel) return false;
    return NEXT[order.status].includes(next as OrderStatus);
  };
  const company = order.company || order.answers?.company?.value;
  const request = order.status !== "cancelled" ? order.dateRequests.find((r) => r.status === "requested") : undefined;
  const teams = fleet.data?.teams ?? [];
  const vehicles = fleet.data?.vehicles ?? [];
  // A team or vehicle that is no longer in the active list still shows as assigned.
  const teamOptions = order.team && !teams.some((t) => t.id === order.team!.id) ? [...teams, order.team] : teams;
  const vehicleOptions = order.vehicle && !vehicles.some((v) => v.id === order.vehicle!.id) ? [...vehicles, order.vehicle] : vehicles;

  const saveLines = (lines: LineSave[]) => {
    const saving = patch.mutateAsync({ lines });
    lastSave.current = saving.then(() => true, () => false);
    return saving;
  };

  // Every stage change opens the two-step dialog; nothing is booked from the select alone.
  const onStage = (next: Stage) => {
    if (next === stage) return;
    if ((next === "deposit" || next === "paid") && order.status !== "confirmed") return void toast(tx("payStepFirst"));
    setDialog(next as StageKind);
  };

  // The customer's own terms suggest the fee: inside the free period, the
  // fee from Settings; the office may charge less, more or nothing.
  const suggestedFee = (() => {
    const startsAt = order.scheduledDate ? new Date(`${order.scheduledDate}T${(order.scheduledTime ?? "09:00").slice(0, 5)}:00`) : null;
    const hoursLeft = startsAt ? (startsAt.getTime() - Date.now()) / 3_600_000 : Number.POSITIVE_INFINITY;
    return hoursLeft < cancellation.freeHours ? cancellation.fee : "0";
  })();

  // Done is final for the customer (and opens the invoice): say what does
  // not look finished yet, and let the office decide.
  const today = new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Berlin" });
  const lastDay = order.scheduledSecondDate && order.scheduledSecondDate > (order.scheduledDate ?? "") ? order.scheduledSecondDate : order.scheduledDate;
  // Finishing before the booked day asks for the day the work was really done.
  const earlyFrom = lastDay && lastDay > today ? lastDay : null;
  const doneWarnings = (): string[] => {
    const warnings: string[] = [];
    if (earlyFrom) warnings.push(tx("doneEarly", { d: new Date(`${earlyFrom}T12:00:00`).toLocaleDateString(dateTag(locale), { day: "numeric", month: "long", year: "numeric" }) }));
    const offers = order.routing?.offers ?? [];
    const current = offers[offers.length - 1];
    if (!order.team) warnings.push(tx("doneNoTeam"));
    else if (current && current.status !== "accepted") warnings.push(tx("doneTeamOpen"));
    const day = queryClient.getQueryData<{ signature: unknown }>(["admin", "orders", "job-day", id]);
    if (day && !day.signature) warnings.push(tx("doneUnsigned"));
    return warnings;
  };

  const saveStage = async (result: StageResult) => {
    setSaving(true);
    try {
      if ("fee" in result) {
        await cancelOrder.mutateAsync(Number.parseFloat(result.fee) > 0 ? result.fee : undefined);
      } else if (!("amount" in result)) {
        await changeStatus.mutateAsync(result.kind === "completed" && result.completedOn ? { status: result.kind, completedOn: result.completedOn } : { status: result.kind });
      } else {
        // Services of the same booking the office confirms along with the payment.
        // One already confirmed (a retry after a failed payment) is skipped.
        const pending = result.confirmFirst.filter((sibling) => order.bundle?.orders.find((entry) => entry.id === sibling)?.status !== "confirmed");
        try {
          for (const sibling of pending) await sdk.http.patch(`/api/orders/${sibling}/status`, { status: "confirmed" });
        } catch (error) {
          failed(error);
          void detail.refetch();
          throw error;
        }
        if (result.kind === "deposit" && order.bundle) {
          await bookPayment.mutateAsync({ path: `/api/payments/bundles/${order.bundle.id}`, body: { amount: result.amount, method: result.method } });
        } else {
          await bookPayment.mutateAsync({
            path: `/api/payments/${order.id}`,
            // A deposit stays a deposit while part of it is still open.
            body: { amount: result.amount, kind: result.kind === "deposit" && depositOpen > 0 ? "deposit" : "balance", method: result.method },
          });
        }
      }
      setDialog(null);
    } catch {
      // Already told: each step's own error toast. What did go through shows at once.
      void detail.refetch();
    } finally {
      setSaving(false);
    }
  };

  // Fields save as they are left; the button leaves the one being typed in
  // and waits until every save has landed, so the office knows it is stored.
  const saveAll = async () => {
    (document.activeElement as HTMLElement | null)?.blur();
    await new Promise((resolve) => setTimeout(resolve, 60));
    if (!(await lastSave.current)) return toast(tx("saveFailed"));
    while (queryClient.isMutating() > 0) await new Promise((resolve) => setTimeout(resolve, 120));
    setSavedAt(new Date());
    toast(tx("savedAll"));
  };

  const printOrder = async () => {
    const win = window.open("", "_blank");
    if (!win) return toast(tx("popup"));
    try {
      if (!(await documentExport.open("order", order.id, win, `${order.status === "cancelled" ? "Stornobestaetigung" : order.status === "confirmed" || order.status === "completed" ? "Auftragsbestaetigung" : "Angebot"}-${order.reference}.pdf`))) {
        win.close();
        toast(documentExport.text("pending"));
      }
    } catch {
      win.close();
      toast(documentExport.text("failed"));
    }
  };

  const activeInvoice = invoices.data?.find((entry) => entry.status !== "cancelled");
  const invoice = activeInvoice ?? invoices.data?.[0];
  const invoiceReady = !!invoices.data && !invoices.isError;
  const chip = { display: "inline-flex", alignItems: "center", gap: 6, padding: "5px 10px", borderRadius: 999, background: "#ffffff", border: "1px solid #e3e5de", fontSize: 11.5, whiteSpace: "nowrap", color: "#252b28", textDecoration: "none" } as const;

  return (
    <section data-screen-label="Order" className={styles.detailWrap} style={{ display: "flex", flexDirection: "column", gap: 18 }}>
      <BackLink label={tx("backOrders")} rtl={rtl} onClick={() => router.push(listHref)} />

      {dialog ? (
        <StageDialog
          kind={dialog}
          reference={order.reference}
          orderId={order.id}
          totalGross={order.totalGross}
          depositAmount={order.depositAmount}
          paidAmount={order.paidAmount}
          bundle={dialog === "deposit" ? order.bundle : null}
          method={payMethod}
          suggestedFee={suggestedFee}
          warnings={dialog === "completed" ? doneWarnings() : []}
          earlyFrom={dialog === "completed" ? earlyFrom : null}
          today={today}
          busy={saving}
          onClose={() => setDialog(null)}
          onSave={(result) => void saveStage(result)}
        />
      ) : null}

      <WithdrawalBanner orderId={id} />

      {request ? (
        <div style={{ display: "flex", alignItems: "center", gap: 14, flexWrap: "wrap", padding: "14px 16px", border: "1px solid #f0d78a", borderRadius: 10, background: "#fbf4e4" }}>
          <span style={{ width: 38, height: 38, borderRadius: 8, background: "#ffcb08", color: "#252b28", display: "grid", placeItems: "center", flex: "none" }}>
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M4 5h16v15H4zM4 10h16M9 3v4M15 3v4M9 15l2 2 4-4" />
            </svg>
          </span>
          <div style={{ flex: 1, minWidth: 200, display: "flex", flexDirection: "column", gap: 3 }}>
            <b style={{ fontSize: 13.5, fontWeight: 650, color: "#3d3200" }}>{tx("rqTitle")}</b>
            <span style={{ fontSize: 13, color: "#5c4a00" }}>{tx("rqText", { d: [longDate(request.requestedDate), request.requestedTime].filter(Boolean).join(rtl ? "، " : ", ") })}</span>
            {request.reason ? <small style={{ fontSize: 12, color: "#5c4a00", unicodeBidi: "plaintext", textAlign: "start" }}>“{request.reason}”</small> : null}
          </div>
          {canWrite ? (
            <div style={{ display: "flex", gap: 8, flex: "none" }}>
              <button
                type="button"
                className={styles.approve}
                disabled={decide.isPending}
                onClick={() => decide.mutate({ requestId: request.id, approve: true, note: tx("rqOkNote", { d: longDate(request.requestedDate) }) })}
                style={{ minHeight: 38, padding: "0 16px", border: "1px solid #3f705a", borderRadius: 6, background: "#3f705a", color: "#ffffff", fontSize: 12, fontWeight: 600, whiteSpace: "nowrap" }}
              >
                {tx("rqOk")}
              </button>
              <button
                type="button"
                disabled={decide.isPending}
                onClick={() => decide.mutate({ requestId: request.id, approve: false })}
                style={{ minHeight: 38, padding: "0 14px", border: "1px solid #cfb460", borderRadius: 6, background: "#ffffff", color: "#5c4a00", fontSize: 12, fontWeight: 600, whiteSpace: "nowrap" }}
              >
                {tx("rqNo")}
              </button>
            </div>
          ) : null}
        </div>
      ) : null}

      <div style={{ display: "flex", alignItems: "flex-end", justifyContent: "space-between", gap: 16, flexWrap: "wrap" }}>
        <div style={{ minWidth: 0, display: "flex", flexDirection: "column", gap: 9 }}>
          <span style={{ fontSize: 10.5, fontWeight: 650, letterSpacing: rtl ? 0 : "1.5px", color: "#686c65" }}>
            {tx("order")} · <bdi dir="ltr">{order.reference}</bdi> · <bdi>{created}</bdi>
          </span>
          <h1 style={{ fontSize: 32, fontWeight: 600, letterSpacing: rtl ? 0 : "-0.9px", lineHeight: 1.15 }}>{order.contactName || "—"}</h1>
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
            <span style={{ ...chip, fontWeight: 600 }}>
              <i style={{ display: "block", width: 7, height: 7, borderRadius: 2, background: SERVICE_COLOURS[order.serviceType] ?? "#686c65" }} />
              {serviceName(order.serviceType)}
            </span>
            <span style={{ padding: "5px 10px", borderRadius: 999, background: "#f1f1ea", fontSize: 11.5, fontWeight: 550, whiteSpace: "nowrap" }}>
              {order.customerType === "business" ? `${tx("business")}${company ? ` · ${company}` : ""}` : tx("private")}
            </span>
            <a href={`mailto:${order.contactEmail}`} style={{ ...chip, maxWidth: "100%", minWidth: 0, overflow: "hidden", textOverflow: "ellipsis" }}>
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="#d71635" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M4 4h16a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2zM22 6l-10 7L2 6" />
              </svg>
              {order.contactEmail || "—"}
            </a>
            <a href={`tel:${order.contactPhone.replace(/\s+/g, "")}`} style={chip}>
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="#d71635" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1.9.4 1.8.7 2.7a2 2 0 0 1-.5 2.1L8 9.8a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.7.7a2 2 0 0 1 1.7 2z" />
              </svg>
              <span dir="ltr">{order.contactPhone || "—"}</span>
            </a>
            {/* Where the invoice goes, as given when booking: the customer's own address or the person who pays. */}
            {order.billing ? (
              <span style={{ ...chip, maxWidth: "100%", minWidth: 0, whiteSpace: "normal" }}>
                <b style={{ fontWeight: 600 }}>{tx("billTo")}:</b>
                <span style={{ overflowWrap: "anywhere" }}>
                  {order.billing.payer === "other" ? (
                    <>
                      <bdi>{order.billing.name}</bdi>, <bdi>{order.billing.address}</bdi>
                      {order.billing.email ? <> · <bdi dir="ltr">{order.billing.email}</bdi></> : null}
                      {order.billing.phone ? <> · <bdi dir="ltr">{order.billing.phone}</bdi></> : null}
                    </>
                  ) : <bdi>{order.billing.address}</bdi>}
                </span>
              </span>
            ) : null}
          </div>
        </div>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
          {canWrite ? (
            <span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
              {savedAt && pendingSaves === 0 ? (
                <small style={{ fontSize: 11.5, color: "#3f705a", whiteSpace: "nowrap" }}>
                  ✓ {tx("savedAt", { t: savedAt.toLocaleTimeString(loc, { hour: "2-digit", minute: "2-digit" }) })}
                </small>
              ) : null}
              <button
                type="button"
                data-testid="order-save"
                className={styles.lineBtn}
                disabled={pendingSaves > 0}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => void saveAll()}
                style={{ display: "inline-flex", alignItems: "center", gap: 8, whiteSpace: "nowrap", minHeight: 41, padding: "0 15px", border: "1px solid #3f705a", borderRadius: 8, background: "#ffffff", color: "#252b28", fontSize: 12, fontWeight: 600 }}
              >
                {pendingSaves > 0 ? <span className="a-spin" /> : (
                  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#3f705a" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2zM17 21v-8H7v8M7 3v5h8" />
                  </svg>
                )}
                {pendingSaves > 0 ? tx("saving") : tx("saveAll")}
              </button>
            </span>
          ) : null}
          <select
            value={stage}
            aria-label={tx("status")}
            disabled={!canWrite || changeStatus.isPending || bookPayment.isPending || STAGES.every((s) => s === stage || !reachable(s))}
            onChange={(e) => onStage(e.target.value as Stage)}
            style={{ height: 41, whiteSpace: "nowrap", padding: "0 12px", border: `1px solid ${sStyle.border}`, borderRadius: 8, background: sStyle.bg, color: sStyle.fg, fontSize: 12.5, fontWeight: 650, opacity: 1 }}
          >
            {STAGES.map((s) => (
              <option key={s} value={s} disabled={s !== stage && !reachable(s)}>
                {s === "deposit" ? tx("st_deposit") : s === "paid" ? tx("st_paid") : st(s)}
              </option>
            ))}
          </select>
          <button
            type="button"
            className={styles.lineBtn}
            onClick={printOrder}
            style={{ display: "inline-flex", alignItems: "center", gap: 8, whiteSpace: "nowrap", minHeight: 41, padding: "0 15px", border: "1px solid #d71635", borderRadius: 8, background: "#ffffff", color: "#252b28", fontSize: 12, fontWeight: 550 }}
          >
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8zM14 2v6h6M12 18v-6M9 15l3 3 3-3" />
            </svg>
            {order.status === "cancelled" ? tx("pdfCancelled") : order.status === "confirmed" || order.status === "completed" ? tx("pdfConfirmed") : tx("pdf")}
          </button>
          {canWrite && order.status !== "cancelled" && order.status !== "completed" ? (
            <button
              type="button"
              className={styles.redBtn}
              disabled={order.price.lines.length === 0 || sendQuote.isPending}
              onClick={() => void lastSave.current.then((saved) => saved ? sendQuote.mutate() : toast(tx("saveFailed")))}
              style={{ display: "inline-flex", alignItems: "center", gap: 8, whiteSpace: "nowrap", minHeight: 41, padding: "0 16px", border: "1px solid #d71635", borderRadius: 8, background: "#d71635", color: "#ffffff", fontSize: 12, fontWeight: 600 }}
            >
              {sendQuote.isPending ? <span className="a-spin" /> : (
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M22 2 11 13M22 2l-7 20-4-9-9-4z" />
                </svg>
              )}
              {order.status === "confirmed" ? tx("sendConfirmation") : tx("sendQuote")}
            </button>
          ) : null}
        </div>
      </div>

      <div className={styles.detailGrid}>
        <div style={{ minWidth: 0, display: "flex", flexDirection: "column", gap: 14 }}>
          <BookingInfo order={order} editable={canWrite} onSave={(answers) => patch.mutate({ answers })} />
        </div>

        <div className={styles.detailAside}>
          <div style={{ ...card, padding: "18px 20px", display: "flex", flexDirection: "column", gap: 12 }}>
            <h3 style={{ fontSize: 13.5, fontWeight: 650 }}>{tx("assign")}</h3>
            <label style={{ display: "flex", flexDirection: "column", gap: 5, fontSize: 11.5, color: "#686c65" }}>
              {tx("team")}
              <select value={order.teamId ?? ""} disabled={!canAssign} onChange={(e) => patch.mutate({ teamId: e.target.value || null })} style={selectStyle}>
                <option value="">{tx("unassigned")}</option>
                {teamOptions.map((team) => (
                  <option key={team.id} value={team.id}>
                    {teamLabel(team)}
                  </option>
                ))}
              </select>
            </label>
            <label style={{ display: "flex", flexDirection: "column", gap: 5, fontSize: 11.5, color: "#686c65" }}>
              {tx("vehicle")}
              <select value={order.vehicleId ?? ""} disabled={!canAssign} onChange={(e) => patch.mutate({ vehicleId: e.target.value || null })} style={selectStyle}>
                <option value="">{tx("unassigned")}</option>
                {vehicleOptions.map((vehicle) => (
                  <option key={vehicle.id} value={vehicle.id}>
                    {vehicleLabel(vehicle)}
                  </option>
                ))}
              </select>
            </label>
          </div>

          {order.routing ? (
            <div style={{ ...card, padding: "18px 20px", display: "flex", flexDirection: "column", gap: 10 }}>
              <h3 style={{ fontSize: 13.5, fontWeight: 650 }}>{tx("routing")}</h3>
              <dl style={{ margin: 0, display: "flex", flexDirection: "column", gap: 6, fontSize: 12.5 }}>
                {[
                  { label: order.destinationAddress ? tx("aFrom") : tx("aService"), area: order.routing.pickupArea },
                  ...(order.destinationAddress ? [{ label: tx("aTo"), area: order.routing.destinationArea }] : []),
                ].map((row) => (
                  <div key={row.label} style={{ display: "flex", justifyContent: "space-between", gap: 10 }}>
                    <dt style={{ color: "#686c65" }}>{row.label}</dt>
                    <dd style={{ margin: 0, display: "inline-flex", alignItems: "center", gap: 6, fontWeight: 600 }}>
                      {row.area ? <i style={{ display: "block", width: 8, height: 8, borderRadius: "50%", background: row.area.colour }} /> : null}
                      <bdi>{row.area ? row.area.name : tx("noArea")}</bdi>
                    </dd>
                  </div>
                ))}
              </dl>
              <span style={{ fontSize: 11, fontWeight: 650, color: "#686c65", marginTop: 4 }}>{tx("history")}</span>
              {order.routing.assignments.length === 0 ? (
                <small style={{ fontSize: 12, color: "#686c65" }}>{tx("noHistory")}</small>
              ) : (
                <ol style={{ listStyle: "none", margin: 0, padding: 0, display: "flex", flexDirection: "column", gap: 6 }}>
                  {order.routing.assignments.map((step, index) => (
                    <li key={`${step.at}-${index}`} style={{ display: "flex", gap: 8, fontSize: 12, lineHeight: 1.45 }}>
                      <i style={{ display: "block", width: 7, height: 7, marginTop: 5, borderRadius: "50%", background: step.to ? "#3f705a" : "#686c65", flex: "none" }} />
                      <span>
                        <bdi>
                          {step.automatic
                            ? step.to
                              ? tx("autoTo", { team: step.to })
                              : tx("autoNone")
                            : step.to
                              ? tx("byTo", { who: step.by ?? "—", team: step.to })
                              : tx("byNone", { who: step.by ?? "—" })}
                        </bdi>
                        <small style={{ display: "block", color: "#686c65" }}>
                          {new Date(step.at).toLocaleString(loc, { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" })}
                        </small>
                      </span>
                    </li>
                  ))}
                </ol>
              )}
              <span style={{ fontSize: 11, fontWeight: 650, color: "#686c65" }}>{tx("offerHistory")}</span>
              {order.routing.offers?.length ? (
                <ul style={{ listStyle: "none", margin: 0, padding: 0, fontSize: 12.5 }}>
                  {order.routing.offers.map((offer) => (
                    <li key={offer.createdAt + offer.teamName} style={{ marginBottom: 6 }}>
                      <bdi>{[offer.teamName, tx(`offer_${offer.status}`), offer.areaName, offer.decidedByName].filter(Boolean).join(" · ")}</bdi>
                      <small style={{ display: "block", color: "#686c65" }}>{new Date(offer.decidedAt ?? offer.createdAt).toLocaleString(loc)}</small>
                    </li>
                  ))}
                </ul>
              ) : <small style={{ fontSize: 12, color: "#686c65" }}>{tx("noHistory")}</small>}
            </div>
          ) : null}

          <PricePanel
            order={order}
            editable={canWrite && invoiceReady}
            // The API keeps the price of a cancelled order, and of one with an invoice, fixed
            // (only the draft the system drafted on completion follows it): say so instead of offering edits it refuses.
            lockedBy={order.status === "cancelled" ? { cancelled: true } : invoice && invoice.status !== "cancelled" && !(invoice.status === "draft" && invoice.automatic) ? { invoice: invoice.number } : null}
            onSave={saveLines}
          />
          {order.status === "cancelled" && Number(order.cancellationFee) > 0 ? (
            <p style={{ ...card, padding: "14px 20px", fontSize: 13 }}>
              {t("orders.cancellationFee", { values: { amount: money(order.cancellationFee) } })}
            </p>
          ) : null}

          {order.bundle ? (
            <BundlePanel
              bundle={order.bundle}
              orderId={id}
              canPay={can("payments.write") && order.status !== "cancelled"}
              onPay={() => setDialog("deposit")}
              onChanged={() => {
                void queryClient.invalidateQueries({ queryKey: ["admin", "orders", "detail", id] });
                void queryClient.invalidateQueries({ queryKey: ["admin", "orders", "payments", id] });
                void queryClient.invalidateQueries({ queryKey: ["admin", "orders", "invoice", id] });
              }}
            />
          ) : null}

          {/* Roles without payments.read (customer service) get a 404 from the ledger: no panel for them. */}
          {can("payments.read") && (order.status !== "cancelled" || Number(order.paidAmount) > 0) ? (
            <PaymentsPanel
              orderId={id}
              depositAmount={order.depositAmount}
              preferCash={/Zahlungswunsch:\s*bar/i.test(order.notes ?? "") || order.answers?.["pay.method"]?.value === "cash"}
              canWrite={can("payments.write") && order.status !== "quoted"}
              onChanged={() => {
                void queryClient.invalidateQueries({ queryKey: ["admin", "orders", "detail", id] });
                void queryClient.invalidateQueries({ queryKey: ["admin", "orders", "invoice", id] });
              }}
            />
          ) : null}

          <div style={{ ...card, padding: "18px 20px", display: "flex", flexDirection: "column", gap: 10 }}>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10 }}>
              <h3 style={{ fontSize: 13.5, fontWeight: 650 }}>{tx("invoice")}</h3>
              {invoice ? (
                <span style={{ padding: "3px 9px", borderRadius: 999, background: (INVOICE_PILL[invoice.status] ?? INVOICE_PILL.draft!).bg, color: (INVOICE_PILL[invoice.status] ?? INVOICE_PILL.draft!).fg, fontSize: 10.5, fontWeight: 650 }}>
                  {invoice.status in INVOICE_PILL ? tx(`iv_${invoice.status}` as "iv_draft") : invoice.status}
                </span>
              ) : null}
            </div>
            {invoices.isError ? (
              <div role="alert">
                {tx("invoiceError")}{" "}
                <button type="button" className="a-link-btn" onClick={() => void invoices.refetch()}>{tx("retry")}</button>
              </div>
            ) : !invoiceReady ? <div className="a-skel" style={{ height: 30 }} /> : invoice ? (
              <>
                <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", gap: 10, flexWrap: "wrap" }}>
                  <b style={{ font: "600 13px ui-monospace,Menlo,monospace" }}>
                    <bdi dir="ltr">{invoice.number}</bdi>
                  </b>
                  <span style={{ fontSize: 12, color: "#686c65" }}>
                    {invoice.totalGross ? <span dir="ltr">{money(invoice.totalGross)}</span> : null}
                    {invoice.dueDate && invoice.status !== "paid" && invoice.status !== "cancelled" ? ` · ${tx("invoiceDue", { d: new Date(`${invoice.dueDate}T12:00:00`).toLocaleDateString(loc, { day: "numeric", month: "short" }) })}` : ""}
                  </span>
                </div>
                <button type="button" className="a-link-btn" style={{ alignSelf: "flex-start" }} onClick={() => router.push(`/${locale}${ADMIN_PATHS.invoices}`)}>
                  {tx("invoiceOpen")}
                </button>
              </>
            ) : (
              <>
                <p style={{ fontSize: 12, color: "#686c65" }}>{tx("noInvoice")}</p>
                {!invoiceable && order.status !== "cancelled" ? <p style={{ fontSize: 11.5, color: "#7a5a00" }}>{tx("invoiceNotYet")}</p> : null}
              </>
            )}
            {invoiceReady && !activeInvoice && can("payments.write") && (order.status !== "cancelled" || invoiceable) ? (
              <button
                type="button"
                className={styles.lineBtn}
                disabled={!invoiceable}
                title={invoiceable ? undefined : tx("invoiceNotYet")}
                onClick={() => router.push(`/${locale}${ADMIN_PATHS.invoices}/neu?orderId=${id}`)}
                style={{ alignSelf: "flex-start", display: "inline-flex", alignItems: "center", gap: 7, minHeight: 36, padding: "0 13px", border: "1px solid #d71635", borderRadius: 6, background: "#ffffff", color: "#252b28", fontSize: 12, fontWeight: 550 }}
              >
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M6 2h9l5 5v15H6zM14 2v6h6M9 13h7M9 17h5" />
                </svg>
                {tx("createInvoice")}
              </button>
            ) : null}
          </div>

          <div style={{ ...card, padding: "18px 20px", display: "flex", flexDirection: "column", gap: 8 }}>
            <h3 style={{ fontSize: 13.5, fontWeight: 650 }}>{tx("notes")}</h3>
            <textarea
              value={notes}
              disabled={!canWrite}
              onChange={(e) => setNotes(e.target.value)}
              onBlur={() => notes !== (order.internalNotes ?? "") && patch.mutate({ internalNotes: notes })}
              placeholder={tx("notesPh")}
              rows={4}
              style={{ width: "100%", padding: "10px 12px", border: "1px solid #cfd3cb", borderRadius: 6, background: "#ffffff", fontSize: 13, resize: "vertical", lineHeight: 1.5 }}
            />
          </div>

          {/* The day's checklist belongs to work that happens: not before it is confirmed, not after a cancellation (its photos stay under files). */}
          {order.status === "confirmed" || order.status === "completed" ? <JobDayPanel orderId={id} /> : null}

          <div style={{ ...card, padding: "18px 20px", display: "flex", flexDirection: "column", gap: 12 }}>
            <h3 style={{ fontSize: 13.5, fontWeight: 650 }}>{tx("records")}</h3>
            <OrderRecords orderId={id} canWrite={canWrite} />
          </div>
        </div>
      </div>
    </section>
  );
}

function BackLink({ label, rtl, onClick }: { label: string; rtl: boolean; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} style={{ alignSelf: "flex-start", display: "inline-flex", alignItems: "center", gap: 6, padding: "2px 0", border: 0, background: "transparent", color: "#d71635", fontSize: 12, fontWeight: 600 }}>
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d={rtl ? "M9 18l6-6-6-6" : "M15 18l-6-6 6-6"} />
      </svg>
      {label}
    </button>
  );
}
