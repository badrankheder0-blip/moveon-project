"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useState } from "react";

import { AdminShell, useToast } from "@/app/components/admin/AdminShell";
import { approvalsKey, downloadFrom, type Approval, type ApprovalStatus } from "@/lib/admin/approvals";
import { dateTag, money } from "@/lib/admin/format";
import { ADMIN_PATHS, type AdminView } from "@/lib/admin/nav";
import { defineText, useText, type TextFn } from "@/lib/admin/text";
import { ApiError, useApi } from "@/lib/api";
import { useI18n } from "@/lib/i18n/provider";

/**
 * Approvals: the sensitive money actions waiting for the owner.
 *
 * The owner (Super Admin) sees every request — who asked, for what, the
 * amount, the customer and the order — and approves or rejects it, with a
 * reason if he likes. Approving carries the action out exactly as it was
 * asked; rejecting changes nothing. Everyone else sees their own requests:
 * waiting, approved (an approved DATEV export is downloaded from here, once),
 * rejected with the owner's reason, or failed with why.
 *
 * The API decides who may decide; this screen only shows the buttons to the
 * owner.
 */

const TEXT = defineText({
  title: { de: "Freigaben", en: "Approvals", ar: "طلبات الموافقة", tr: "Onaylar" },
  subOwner: {
    de: "Rechnungen, Barzahlungen und Exporte Ihrer Mitarbeiter warten hier auf Ihre Freigabe. Erst nach „Freigeben“ werden sie wirksam.",
    en: "Invoices, cash payments and exports by your staff wait here for your approval. They take effect only once you approve them.",
    ar: "الفواتير والدفعات النقدية وعمليات التصدير التي يقوم بها موظفوك تنتظر موافقتك هنا، ولا تُنفَّذ إلا بعد أن توافق عليها.",
    tr: "Çalışanlarınızın faturaları, nakit ödemeleri ve dışa aktarımları burada onayınızı bekler. Ancak onayladığınızda geçerli olur.",
  },
  subMine: {
    de: "Ihre Anfragen an den Inhaber und ihr Stand.",
    en: "Your requests to the owner and where they stand.",
    ar: "طلبات الموافقة التي أرسلتها إلى المالك وحالة كل منها.",
    tr: "Sahibe gönderdiğiniz talepler ve durumları.",
  },
  tabPending: { de: "Offen", en: "Pending", ar: "بانتظار القرار", tr: "Bekleyen" },
  tabAll: { de: "Alle", en: "All", ar: "الكل", tr: "Tümü" },
  empty: { de: "Keine Anfragen.", en: "No requests.", ar: "لا توجد طلبات موافقة.", tr: "Talep yok." },
  loadFailed: { de: "Die Anfragen konnten nicht geladen werden.", en: "The requests could not be loaded.", ar: "تعذّر تحميل طلبات الموافقة.", tr: "Talepler yüklenemedi." },
  approve: { de: "Freigeben", en: "Approve", ar: "موافقة", tr: "Onayla" },
  reject: { de: "Ablehnen", en: "Reject", ar: "رفض", tr: "Reddet" },
  reasonPh: { de: "Begründung (optional, der Mitarbeiter sieht sie)", en: "Reason (optional, the employee sees it)", ar: "سبب الرفض (اختياري، يراه الموظف)", tr: "Sebep (isteğe bağlı, çalışan görür)" },
  confirmReject: { de: "Ablehnung bestätigen", en: "Confirm rejection", ar: "تأكيد الرفض", tr: "Reddi onayla" },
  cancel: { de: "Abbrechen", en: "Cancel", ar: "إلغاء", tr: "İptal" },
  approved: { de: "Freigegeben. Die Aktion wurde ausgeführt.", en: "Approved. The action has been carried out.", ar: "تمت الموافقة وتم تنفيذ العملية.", tr: "Onaylandı. İşlem uygulandı." },
  failedRun: { de: "Freigegeben, aber nicht ausführbar: {why}", en: "Approved, but it could not be carried out: {why}", ar: "تمت الموافقة لكن تعذّر التنفيذ: {why}", tr: "Onaylandı ama uygulanamadı: {why}" },
  rejected: { de: "Abgelehnt. Es wurde nichts geändert.", en: "Rejected. Nothing was changed.", ar: "تم الرفض ولم يتغيّر أي شيء.", tr: "Reddedildi. Hiçbir şey değişmedi." },
  failed: { de: "Das hat nicht geklappt. Bitte erneut versuchen.", en: "That didn't work. Please try again.", ar: "لم تنجح العملية. حاول مرة أخرى.", tr: "Bu işe yaramadı. Lütfen tekrar deneyin." },
  download: { de: "Herunterladen", en: "Download", ar: "تنزيل", tr: "İndir" },
  downloaded: { de: "Heruntergeladen", en: "Downloaded", ar: "تم التنزيل", tr: "İndirildi" },
  exportHint: {
    de: "Freigegeben: Laden Sie den Export über die Schaltfläche „Freigegebenen Export herunterladen“ auf der Seite herunter.",
    en: "Approved: download it with “Download approved export” on its page.",
    ar: "تمت الموافقة: نزّل الملف بزر «تنزيل التصدير الموافق عليه» في صفحته.",
    tr: "Onaylandı: sayfasındaki “Onaylanan dışa aktarmayı indir” düğmesiyle indirin.",
  },
  page: { de: "Seite", en: "Page", ar: "الصفحة", tr: "Sayfa" },
  format: { de: "Format", en: "Format", ar: "الصيغة", tr: "Biçim" },
  file: { de: "Datei", en: "File", ar: "الملف", tr: "Dosya" },
  rows: { de: "Zeilen", en: "Rows", ar: "عدد الصفوف", tr: "Satır" },
  filters: { de: "Filter", en: "Filters", ar: "الفلاتر", tr: "Filtreler" },
  noFilters: { de: "keine (alles)", en: "none (everything)", ar: "بدون فلاتر (كل البيانات)", tr: "yok (tümü)" },
  pg_orders: { de: "Aufträge", en: "Orders", ar: "الطلبات", tr: "Siparişler" },
  pg_reports: { de: "Berichte", en: "Reports", ar: "التقارير", tr: "Raporlar" },
  pg_customers: { de: "Kunden", en: "Customers", ar: "الزبائن", tr: "Müşteriler" },
  pg_quotes: { de: "Angebote", en: "Quotes", ar: "عروض الأسعار", tr: "Teklifler" },
  pg_inbox: { de: "Website-Posteingang", en: "Website inbox", ar: "وارد الموقع", tr: "Web sitesi gelen kutusu" },
  pg_invoices: { de: "Rechnungen", en: "Invoices", ar: "الفواتير", tr: "Faturalar" },
  pg_claims: { de: "Schadensfälle", en: "Damage cases", ar: "حالات الأضرار", tr: "Hasar dosyaları" },
  pg_reviews: { de: "Bewertungen", en: "Reviews", ar: "التقييمات", tr: "Değerlendirmeler" },
  pg_staff: { de: "Mitarbeiter", en: "Employees", ar: "الموظفون", tr: "Çalışanlar" },
  pg_users: { de: "Admin-Benutzer", en: "Admin users", ar: "مستخدمو لوحة الإدارة", tr: "Yönetici kullanıcılar" },
  pg_discounts: { de: "Rabattcodes", en: "Discount codes", ar: "أكواد الخصم", tr: "İndirim kodları" },
  pg_catalog: { de: "Katalog", en: "Catalogue", ar: "الكتالوج", tr: "Katalog" },
  pg_applications: { de: "Bewerbungen", en: "Job applications", ar: "طلبات التوظيف", tr: "İş başvuruları" },
  pg_audit: { de: "Protokoll", en: "Audit log", ar: "سجل العمليات", tr: "İşlem kaydı" },

  st_pending: { de: "Wartet", en: "Waiting", ar: "بانتظار القرار", tr: "Bekliyor" },
  st_approved: { de: "Freigegeben", en: "Approved", ar: "تمت الموافقة", tr: "Onaylandı" },
  st_rejected: { de: "Abgelehnt", en: "Rejected", ar: "مرفوض", tr: "Reddedildi" },
  st_failed: { de: "Nicht ausführbar", en: "Could not be carried out", ar: "تعذّر التنفيذ", tr: "Uygulanamadı" },

  k_invoice_create: { de: "Rechnung ausstellen", en: "Issue an invoice", ar: "إصدار فاتورة", tr: "Fatura kesme" },
  k_invoice_status: { de: "Rechnung ändern", en: "Change an invoice", ar: "تعديل فاتورة", tr: "Fatura değişikliği" },
  k_payment_record: { de: "Zahlung erfassen", en: "Record a payment", ar: "تسجيل دفعة", tr: "Ödeme kaydı" },
  k_export_datev: { de: "Export für Steuerberater", en: "Export for accountant", ar: "تصدير للمحاسب", tr: "Muhasebeci için dışa aktarma" },
  k_export_document: { de: "PDF-Export", en: "PDF export", ar: "تصدير PDF", tr: "PDF dışa aktarma" },
  k_export_data: { de: "Datenexport", en: "Data export", ar: "تصدير بيانات", tr: "Veri dışa aktarma" },
  k_import_invoices: { de: "Rechnungsimport (CSV)", en: "Invoice import (CSV)", ar: "استيراد فواتير (CSV)", tr: "Fatura içe aktarma (CSV)" },

  a_paid: { de: "als bezahlt markieren (Zahlung bestätigen)", en: "mark as paid (confirm the payment)", ar: "تسجيلها كمدفوعة (تأكيد الدفع)", tr: "ödendi olarak işaretle (ödemeyi onayla)" },
  a_unpaid: { de: "Zahlung zurücknehmen", en: "undo the payment", ar: "إلغاء تسجيل الدفع", tr: "ödemeyi geri al" },
  a_sent: { de: "als versendet markieren", en: "mark as sent", ar: "تسجيلها كمُرسلة", tr: "gönderildi olarak işaretle" },
  a_cancelled: { de: "stornieren", en: "cancel it", ar: "إلغاؤها", tr: "iptal et" },

  by: { de: "Von", en: "By", ar: "مقدّم الطلب", tr: "Talep eden" },
  amount: { de: "Betrag", en: "Amount", ar: "المبلغ", tr: "Tutar" },
  customer: { de: "Kunde", en: "Customer", ar: "الزبون", tr: "Müşteri" },
  order: { de: "Auftrag", en: "Order", ar: "الطلب", tr: "Sipariş" },
  invoice: { de: "Rechnung", en: "Invoice", ar: "الفاتورة", tr: "Fatura" },
  change: { de: "Änderung", en: "Change", ar: "التغيير", tr: "Değişiklik" },
  method: { de: "Zahlungsart", en: "Method", ar: "طريقة الدفع", tr: "Yöntem" },
  month: { de: "Monat", en: "Month", ar: "الشهر", tr: "Ay" },
  period: { de: "Zeitraum", en: "Period", ar: "الفترة", tr: "Dönem" },
  days: { de: "letzte {n} Tage", en: "last {n} days", ar: "آخر {n} يوماً", tr: "son {n} gün" },
  asked: { de: "Angefragt", en: "Asked", ar: "تاريخ الطلب", tr: "Talep zamanı" },
  decided: { de: "Entschieden von {who} · {when}", en: "Decided by {who} · {when}", ar: "صاحب القرار: {who} · {when}", tr: "{who} karar verdi · {when}" },
  note: { de: "Begründung", en: "Reason", ar: "السبب", tr: "Sebep" },
  result: { de: "Ergebnis", en: "Result", ar: "النتيجة", tr: "Sonuç" },
  m_cash: { de: "Bar", en: "Cash", ar: "نقداً", tr: "Nakit" },
  m_card: { de: "Karte", en: "Card", ar: "بطاقة", tr: "Kart" },
  m_online: { de: "Online (Stripe)", en: "Online (Stripe)", ar: "عبر الإنترنت (Stripe)", tr: "Çevrimiçi (Stripe)" },
  m_bank_transfer: { de: "Überweisung", en: "Bank transfer", ar: "تحويل بنكي", tr: "Havale" },
});

type Tx = TextFn<typeof TEXT>;

const PILL: Record<ApprovalStatus, { bg: string; fg: string }> = {
  pending: { bg: "#fbf4e4", fg: "#5c4a00" },
  approved: { bg: "#edf5ed", fg: "#3f705a" },
  rejected: { bg: "#fff6f6", fg: "#b7122b" },
  failed: { bg: "#f5f5f0", fg: "#4a514d" },
};

export default function ApprovalsPage() {
  return (
    <AdminShell view="approvals">
      <Approvals />
    </AdminShell>
  );
}

function Approvals() {
  const { sdk, user } = useApi();
  const { locale } = useI18n();
  const tx = useText(TEXT);
  const toast = useToast();
  const queryClient = useQueryClient();
  const owner = user?.role === "super_admin";
  const [tab, setTab] = useState<"pending" | "all">(owner ? "pending" : "all");
  const [rejecting, setRejecting] = useState<{ id: string; note: string } | null>(null);

  const list = useQuery({
    queryKey: [...approvalsKey, owner ? "all" : "mine", tab],
    queryFn: () =>
      sdk.http.get<{ items: Approval[]; owner: boolean }>("/api/approvals", {
        scope: owner ? "all" : "mine",
        ...(tab === "pending" ? { status: "pending" } : {}),
        limit: 200,
      }),
    refetchInterval: 20_000,
  });

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: approvalsKey });
    void queryClient.invalidateQueries({ queryKey: ["admin", "counts"] });
    // What an approval changed: invoices, orders, the audit trail.
    void queryClient.invalidateQueries({ queryKey: ["invoices"] });
  };

  const decide = useMutation({
    mutationFn: ({ id, approve, note }: { id: string; approve: boolean; note?: string }) =>
      sdk.http.post<{ approval: Approval }>(`/api/approvals/${id}/${approve ? "approve" : "reject"}`, note ? { note } : {}),
    onSuccess: ({ approval }) => {
      setRejecting(null);
      refresh();
      toast(approval.status === "approved" ? tx("approved") : approval.status === "failed" ? tx("failedRun", { why: approval.decisionNote ?? "" }) : tx("rejected"));
    },
    onError: (error) => {
      refresh();
      toast(error instanceof ApiError && error.status < 500 ? error.message : tx("failed"));
    },
  });

  const download = async (item: Approval) => {
    const month = String(item.payload.month ?? "");
    const extra = ["revenueAccount", "consultant", "client", "format", "lang"]
      .filter((key) => typeof item.payload[key] === "string")
      .map((key) => `&${key}=${encodeURIComponent(String(item.payload[key]))}`)
      .join("");
    const filename = item.payload.format === "xlsx" ? `mon-accountant-${month}-${String(item.payload.lang ?? "de")}.xlsx` : `EXTF_Buchungsstapel_${month}.csv`;
    const done = await downloadFrom(sdk, `/api/invoices/export/datev?month=${encodeURIComponent(month)}${extra}&approvalId=${item.id}`, filename);
    refresh();
    toast(done.ok ? tx("downloaded") : tx("failed"));
  };

  const loc = dateTag(locale);
  const when = (iso: string) => new Date(iso).toLocaleString(loc, { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
  const items = list.data?.items ?? [];
  const btn = { minHeight: 34, padding: "0 14px", borderRadius: 7, fontSize: 12.5, fontWeight: 600, cursor: "pointer" } as const;

  return (
    <section style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <div>
        <h1 style={{ fontSize: 30, fontWeight: 600, lineHeight: 1.2 }}>{tx("title")}</h1>
        <p style={{ color: "#686c65", fontSize: 13, marginTop: 6, maxWidth: 680 }}>{tx(owner ? "subOwner" : "subMine")}</p>
      </div>

      <div style={{ display: "flex", gap: 6 }}>
        {(["pending", "all"] as const).map((key) => (
          <button
            key={key}
            type="button"
            aria-pressed={tab === key}
            onClick={() => setTab(key)}
            style={{ ...btn, border: `1px solid ${tab === key ? "#252b28" : "#e3e5de"}`, background: tab === key ? "#252b28" : "#ffffff", color: tab === key ? "#ffffff" : "#4a514d" }}
          >
            {tx(key === "pending" ? "tabPending" : "tabAll")}
          </button>
        ))}
      </div>

      {list.isError ? <div role="alert" className="a-note is-error">{tx("loadFailed")}</div> : null}

      <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        {list.isLoading ? <div className="a-skel" style={{ height: 90 }} /> : null}
        {!list.isLoading && items.length === 0 ? (
          <p style={{ padding: "36px 18px", textAlign: "center", color: "#686c65", fontSize: 13, background: "#ffffff", border: "1px solid #e3e5de", borderRadius: 12 }}>{tx("empty")}</p>
        ) : null}

        {items.map((item) => {
          const pill = PILL[item.status];
          const facts = factsOf(item, tx, locale);
          const busy = decide.isPending && decide.variables?.id === item.id;
          return (
            <article key={item.id} style={{ background: "#ffffff", border: `1px solid ${item.status === "pending" ? "#f0d78a" : "#e3e5de"}`, borderRadius: 12, padding: "14px 18px", display: "flex", flexDirection: "column", gap: 10 }}>
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, flexWrap: "wrap" }}>
                <b style={{ fontSize: 14.5, fontWeight: 650 }}>{kindLabel(item, tx)}</b>
                <span style={{ padding: "4px 10px", borderRadius: 999, background: pill.bg, color: pill.fg, fontSize: 11, fontWeight: 650 }}>{tx(`st_${item.status}`)}</span>
              </div>

              <dl style={{ margin: 0, display: "grid", gridTemplateColumns: "repeat(auto-fill,minmax(min(100%,190px),1fr))", gap: "8px 18px" }}>
                <Fact label={tx("by")} value={[item.requesterName, item.requesterEmail].filter(Boolean).join(" · ")} />
                {facts.map((fact) => (
                  <Fact key={fact.label} label={fact.label} value={fact.value} href={fact.href} />
                ))}
                <Fact label={tx("asked")} value={when(item.createdAt)} />
              </dl>

              {item.decidedAt ? (
                <small style={{ fontSize: 12, color: "#686c65" }}>{tx("decided", { who: item.deciderName ?? "—", when: when(item.decidedAt) })}</small>
              ) : null}
              {item.decisionNote ? (
                <p style={{ margin: 0, padding: "8px 12px", borderRadius: 8, background: "#fafaf7", fontSize: 12.5 }}>
                  <b>{tx("note")}:</b> <bdi>{item.decisionNote}</bdi>
                </p>
              ) : null}

              {owner && item.status === "pending" ? (
                rejecting?.id === item.id ? (
                  <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
                    <input
                      dir="auto"
                      value={rejecting.note}
                      maxLength={500}
                      placeholder={tx("reasonPh")}
                      onChange={(event) => setRejecting({ id: item.id, note: event.target.value })}
                      style={{ flex: "1 1 260px", height: 36, padding: "0 10px", border: "1px solid #cfd3cb", borderRadius: 7, fontSize: 13 }}
                    />
                    <button type="button" disabled={busy} onClick={() => decide.mutate({ id: item.id, approve: false, ...(rejecting.note.trim() ? { note: rejecting.note.trim() } : {}) })} style={{ ...btn, border: "1px solid #b7122b", background: "#b7122b", color: "#ffffff" }}>
                      {tx("confirmReject")}
                    </button>
                    <button type="button" onClick={() => setRejecting(null)} style={{ ...btn, border: "1px solid #e3e5de", background: "#ffffff", color: "#252b28" }}>
                      {tx("cancel")}
                    </button>
                  </div>
                ) : (
                  <div style={{ display: "flex", gap: 8 }}>
                    <button type="button" disabled={busy} onClick={() => decide.mutate({ id: item.id, approve: true })} style={{ ...btn, border: "1px solid #3f705a", background: "#3f705a", color: "#ffffff" }}>
                      {tx("approve")}
                    </button>
                    <button type="button" disabled={busy} onClick={() => setRejecting({ id: item.id, note: "" })} style={{ ...btn, border: "1px solid #f1c9cf", background: "#fff6f6", color: "#b7122b" }}>
                      {tx("reject")}
                    </button>
                  </div>
                )
              ) : null}

              {!owner && item.status === "approved" && item.kind === "export.datev" ? (
                item.consumedAt ? (
                  <small style={{ fontSize: 12, color: "#3f705a" }}>{tx("downloaded")} · {when(item.consumedAt)}</small>
                ) : (
                  <button type="button" onClick={() => void download(item)} style={{ ...btn, alignSelf: "flex-start", border: "1px solid #d71635", background: "#d71635", color: "#ffffff" }}>
                    {tx("download")}
                  </button>
                )
              ) : null}
              {!owner && item.status === "approved" && item.kind === "export.data" ? (
                item.consumedAt ? (
                  <small style={{ fontSize: 12, color: "#3f705a" }}>{tx("downloaded")} · {when(item.consumedAt)}</small>
                ) : (
                  <small style={{ fontSize: 12, color: "#3f705a" }}>
                    {tx("exportHint")}{" "}
                    {pageHref(String(item.payload.dataset ?? ""), locale) ? (
                      <Link href={pageHref(String(item.payload.dataset ?? ""), locale)!} style={{ color: "#d71635", fontWeight: 600 }}>
                        {pageName(String(item.payload.dataset ?? ""), tx)} →
                      </Link>
                    ) : null}
                  </small>
                )
              ) : null}
            </article>
          );
        })}
      </div>
    </section>
  );
}

function Fact({ label, value, href }: { label: string; value: string; href?: string | undefined }) {
  return (
    <div style={{ minWidth: 0 }}>
      <dt style={{ fontSize: 10.5, fontWeight: 650, color: "#686c65" }}>{label}</dt>
      <dd style={{ margin: 0, fontSize: 13, overflowWrap: "anywhere" }}>
        {href ? (
          <Link href={href} style={{ color: "#d71635", fontWeight: 600 }}>
            <bdi>{value}</bdi>
          </Link>
        ) : (
          <bdi>{value}</bdi>
        )}
      </dd>
    </div>
  );
}

/** The dashboard page an export's table is on. */
const DATASET_VIEW: Record<string, AdminView> = {
  orders: "orders",
  reports: "reports",
  customers: "customers",
  quotes: "quotes",
  inbox: "inbox",
  invoices: "invoices",
  claims: "claims",
  reviews: "reviews",
  staff: "staff",
  users: "users",
  discounts: "discounts",
  catalog: "catalog",
  applications: "jobs",
  audit: "logs",
};

function pageHref(dataset: string, locale: string): string | null {
  const view = DATASET_VIEW[dataset];
  return view ? `/${locale}${ADMIN_PATHS[view]}` : null;
}

function pageName(dataset: string, tx: Tx): string {
  const key = `pg_${dataset}`;
  return key in TEXT ? tx(key as keyof typeof TEXT) : dataset;
}

function kindLabel(item: Approval, tx: Tx): string {
  const key = `k_${item.kind.replace(".", "_")}`;
  return key in TEXT ? tx(key as keyof typeof TEXT) : item.kind;
}

/** What the owner reads before deciding: the amount, the customer, the order, the invoice, the month. */
function factsOf(item: Approval, tx: Tx, locale: string): { label: string; value: string; href?: string }[] {
  const s = item.summary;
  const text = (value: unknown) => (typeof value === "string" || typeof value === "number" ? String(value) : "");
  const facts: { label: string; value: string; href?: string }[] = [];

  if (item.kind === "invoice.status" && text(s.action)) {
    const key = `a_${text(s.action)}`;
    facts.push({ label: tx("change"), value: key in TEXT ? tx(key as keyof typeof TEXT) : text(s.action) });
  }
  if (text(s.amount)) facts.push({ label: tx("amount"), value: money(text(s.amount)) });
  if (item.kind === "payment.record" && text(s.method)) {
    const key = `m_${text(s.method)}`;
    facts.push({ label: tx("method"), value: key in TEXT ? tx(key as keyof typeof TEXT) : text(s.method) });
  }
  if (text(s.customer)) facts.push({ label: tx("customer"), value: text(s.customer) });
  if (text(s.orderReference)) {
    facts.push({
      label: tx("order"),
      value: text(s.orderReference),
      ...(text(s.orderId) ? { href: `/${locale}${ADMIN_PATHS.orders}/${text(s.orderId)}` } : {}),
    });
  }
  if (text(s.invoiceNumber)) facts.push({ label: tx("invoice"), value: text(s.invoiceNumber) });
  if (text(item.result?.invoiceNumber) && !text(s.invoiceNumber)) facts.push({ label: tx("result"), value: text(item.result?.invoiceNumber) });
  if (text(s.month)) facts.push({ label: tx("month"), value: text(s.month) });
  if (text(s.days)) facts.push({ label: tx("period"), value: tx("days", { n: text(s.days) }) });

  // A data export: which page, which format, which filters.
  if (item.kind === "export.document") {
    if (text(s.reference)) facts.push({ label: tx("page"), value: text(s.reference) });
    facts.push({ label: tx("format"), value: "PDF" });
  }
  if (item.kind === "export.data") {
    const dataset = text(item.payload.dataset);
    facts.push({ label: tx("page"), value: pageName(dataset, tx), ...(pageHref(dataset, locale) ? { href: pageHref(dataset, locale)! } : {}) });
    facts.push({ label: tx("format"), value: item.payload.format === "pdf" ? "PDF" : "Excel (CSV)" });
    const filters = (item.payload.filters ?? {}) as Record<string, unknown>;
    const shown = Object.entries(filters)
      .filter(([, value]) => value !== undefined && value !== null && value !== "")
      .map(([key, value]) => `${key}: ${String(value)}`)
      .join(" · ");
    facts.push({ label: tx("filters"), value: shown || tx("noFilters") });
  }
  // An invoice import: the file and what is in it.
  if (item.kind === "import.invoices") {
    if (text(s.fileName)) facts.push({ label: tx("file"), value: text(s.fileName) });
    if (text(s.rows)) facts.push({ label: tx("rows"), value: text(s.rows) });
    if (Array.isArray(s.orders) && s.orders.length) facts.push({ label: tx("order"), value: (s.orders as string[]).join(", ") + (Number(s.rows) > s.orders.length ? " …" : "") });
  }
  if (item.kind === "export.datev" && text(s.format)) facts.push({ label: tx("format"), value: text(s.format) });

  return facts;
}
