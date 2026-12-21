"use client";

import { prefixed, SERVICE_LABELS } from "@mon/core";
import { useMutation } from "@tanstack/react-query";
import Link from "next/link";
import { useState } from "react";

import { useToast } from "@/app/components/admin/AdminShell";
import { fetchSigned, saveBlob } from "@/app/components/admin/office-files";
import { formatDate, money } from "@/lib/admin/format";
import { ADMIN_PATHS } from "@/lib/admin/nav";
import { defineText, useText } from "@/lib/admin/text";
import { ApiError, useApi } from "@/lib/api";
import { useI18n } from "@/lib/i18n/provider";

/**
 * Several services the customer booked in one go. Each stays its own order;
 * this card shows the others, the one deposit the overview email asked for,
 * and books that one transfer once — the server splits it across the
 * services' deposits (POST /api/payments/bundles/:id).
 */
const TEXT = defineText({
  title: { de: "Sammelbuchung", en: "Combined booking", ar: "حجز مجمّع", tr: "Toplu rezervasyon" },
  intro: {
    de: "Zusammen gebucht. Der Kunde zahlt eine Anzahlung für alle Leistungen, mit dieser Nummer als Verwendungszweck.",
    en: "Booked together. The customer pays one deposit for all services, with this number as the transfer reference.",
    ar: "حُجزت معاً. يدفع الزبون دفعة أولى واحدة لكل الخدمات، مع هذا الرقم كمرجع للتحويل.",
    tr: "Birlikte rezerve edildi. Müşteri tüm hizmetler için tek ön ödeme yapar; açıklama olarak bu numarayı kullanır.",
  },
  current: { de: "dieser Auftrag", en: "this order", ar: "هذا الطلب", tr: "bu sipariş" },
  pending: { de: "in Prüfung", en: "being checked", ar: "قيد المراجعة", tr: "inceleniyor" },
  cancelled: { de: "storniert", en: "cancelled", ar: "ملغى", tr: "iptal" },
  total: { de: "Gesamt", en: "Total", ar: "الإجمالي", tr: "Toplam" },
  deposit: { de: "Anzahlung gesamt", en: "Total deposit", ar: "مجموع الدفعة الأولى", tr: "Toplam ön ödeme" },
  due: { de: "Anzahlung offen", en: "Deposit outstanding", ar: "المتبقي من الدفعة الأولى", tr: "Kalan ön ödeme" },
  later: { de: "Kommt mit der Bestätigung dazu", en: "Added once confirmed", ar: "تُضاف عند تأكيد الخدمات المتبقية", tr: "Onaylanınca eklenir" },
  pdf: { de: "Übersicht (PDF)", en: "Overview (PDF)", ar: "الملخص (PDF)", tr: "Genel bakış (PDF)" },
  sent: { de: "Übersicht an den Kunden gesendet", en: "Overview sent to the customer", ar: "أُرسل الملخص إلى الزبون", tr: "Genel bakış müşteriye gönderildi" },
  notSent: { de: "Übersicht noch nicht gesendet", en: "Overview not sent yet", ar: "لم يُرسل الملخص بعد", tr: "Genel bakış henüz gönderilmedi" },
  add: { de: "Sammelzahlung erfassen", en: "Record combined payment", ar: "تسجيل دفعة مجمّعة", tr: "Toplu ödeme kaydet" },
  amount: { de: "Betrag (€)", en: "Amount (€)", ar: "المبلغ (€)", tr: "Tutar (€)" },
  method: { de: "Zahlungsweg", en: "Method", ar: "طريقة الدفع", tr: "Yöntem" },
  m_bank_transfer: { de: "Überweisung", en: "Bank transfer", ar: "تحويل بنكي", tr: "Havale" },
  m_cash: { de: "Bar", en: "Cash", ar: "نقداً", tr: "Nakit" },
  hint: {
    de: "Wird auf die Anzahlungen der Leistungen verteilt, nach Termin; ein Rest auf die offenen Beträge.",
    en: "Split across the services' deposits by date; any rest goes to their open balances.",
    ar: "يُوزَّع على الدفعات الأولى للخدمات حسب الموعد، وأي باقٍ على المبالغ المتبقية.",
    tr: "Hizmetlerin ön ödemelerine tarih sırasıyla dağıtılır; kalan, açık tutarlara gider.",
  },
  save: { de: "Speichern", en: "Save", ar: "حفظ", tr: "Kaydet" },
  cancel: { de: "Abbrechen", en: "Cancel", ar: "إلغاء", tr: "İptal" },
  bad: { de: "Bitte einen Betrag über 0 eingeben, z. B. 198,97.", en: "Enter an amount above 0, e.g. 198.97.", ar: "أدخل مبلغاً أكبر من 0، مثل 198.97.", tr: "0'dan büyük bir tutar girin, ör. 198,97." },
  saved: { de: "Zahlung auf {n} Leistungen verteilt. Der Kunde erhält eine Quittung.", en: "Payment split across {n} services. The customer gets a receipt.", ar: "وُزّعت الدفعة على {n} خدمات. سيصل الزبون إيصال.", tr: "Ödeme {n} hizmete dağıtıldı. Müşteri makbuz alır." },
  requested: { de: "Zur Freigabe an den Inhaber gesendet.", en: "Sent to the owner for approval.", ar: "أُرسلت إلى المالك للموافقة.", tr: "Onay için sahibine gönderildi." },
  failed: { de: "Die Zahlung konnte nicht gespeichert werden.", en: "The payment could not be saved.", ar: "تعذّر حفظ الدفعة.", tr: "Ödeme kaydedilemedi." },
  ...prefixed("s_", SERVICE_LABELS),
});

export interface OrderBundle {
  id: string;
  reference: string;
  sentAt: string | null;
  orders: { id: string; reference: string; serviceType: string; status: string; scheduledDate: string | null; totalGross: string; depositAmount: string; paidAmount: string }[];
  totalGross: string;
  depositAmount: string;
  depositDue: string;
  paidAmount: string;
}

const card = { background: "#ffffff", border: "1px solid #e3e5de", borderRadius: 12, boxShadow: "0 12px 36px #202a2308" } as const;
const field = { height: 36, padding: "0 9px", border: "1px solid #cfd3cb", borderRadius: 6, background: "#ffffff", color: "#252b28", fontSize: 12.5, width: "100%" } as const;
const label = { display: "flex", flexDirection: "column", gap: 4, fontSize: 11.5, fontWeight: 600, color: "#4a514d" } as const;

function parseAmount(raw: string): string | null {
  const text = raw.trim().replace(/\s/g, "");
  const normal = /,\d{1,2}$/.test(text) ? text.replace(/\./g, "").replace(",", ".") : text.replace(/,/g, "");
  if (!/^\d+(\.\d{1,2})?$/.test(normal)) return null;
  const n = Number(normal);
  return n > 0 ? n.toFixed(2) : null;
}

export function BundlePanel({ bundle, orderId, canPay, onChanged, onPay }: { bundle: OrderBundle; orderId: string; canPay: boolean; onChanged: () => void; onPay?: () => void }) {
  const { sdk } = useApi();
  const { locale } = useI18n();
  const tx = useText(TEXT);
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [amount, setAmount] = useState("");
  const [method, setMethod] = useState<"bank_transfer" | "cash">("bank_transfer");
  const [error, setError] = useState("");
  const due = Number(bundle.depositDue);
  const pendingDeposit = bundle.orders.filter((entry) => entry.status === "quoted").reduce((sum, entry) => sum + (Number(entry.depositAmount) || 0), 0);
  const decimal = (value: number) => value.toFixed(2).replace(".", locale === "de" || locale === "tr" ? "," : ".");

  const record = useMutation({
    mutationFn: (body: Record<string, string>) => sdk.http.post<{ shares?: unknown[]; approvals?: unknown[] }>(`/api/payments/bundles/${bundle.id}`, body),
    onSuccess: (result) => {
      toast(result.approvals ? tx("requested") : tx("saved", { n: String(result.shares?.length ?? 0) }));
      setOpen(false);
      onChanged();
    },
    onError: (caught) => setError(caught instanceof ApiError && caught.status < 500 ? caught.message : tx("failed")),
  });

  async function download() {
    try {
      saveBlob(await fetchSigned(sdk, `/api/orders/bundles/${bundle.id}/overview.pdf`), `Buchungsuebersicht-${bundle.reference}.pdf`);
    } catch {
      toast(tx("failed"));
    }
  }

  return (
    <div style={{ ...card, padding: "18px 20px", display: "flex", flexDirection: "column", gap: 10, borderColor: "#f3c7cf" }}>
      <h3 style={{ fontSize: 13.5, fontWeight: 650 }}>
        {tx("title")}{" "}
        <bdi dir="ltr" style={{ font: "600 12.5px ui-monospace,Menlo,monospace" }}>{bundle.reference}</bdi>
      </h3>
      <p style={{ fontSize: 11.5, color: "#686c65" }}>{tx("intro")}</p>
      <ul style={{ display: "flex", flexDirection: "column", gap: 6, margin: 0, padding: 0, listStyle: "none" }}>
        {bundle.orders.map((entry) => (
          <li key={entry.id} style={{ display: "flex", justifyContent: "space-between", gap: 10, fontSize: 12, borderTop: "1px solid #eef0ea", paddingTop: 6, opacity: entry.status === "cancelled" ? 0.55 : 1 }}>
            <span>
              {tx(`s_${entry.serviceType}` as "s_moving")}{" "}
              {entry.id === orderId ? (
                <b><bdi dir="ltr">{entry.reference}</bdi></b>
              ) : (
                <Link href={`/${locale}${ADMIN_PATHS.orders}/${entry.id}`} style={{ color: "#d71635", fontWeight: 600 }}>
                  <bdi dir="ltr">{entry.reference}</bdi>
                </Link>
              )}
              <span style={{ color: "#686c65", fontSize: 11 }}>
                {entry.scheduledDate ? <> · <time dateTime={entry.scheduledDate}>{formatDate(entry.scheduledDate, locale)}</time></> : null}
                {entry.id === orderId ? ` · ${tx("current")}` : ""}
                {entry.status === "quoted" ? ` · ${tx("pending")}` : entry.status === "cancelled" ? ` · ${tx("cancelled")}` : ""}
              </span>
            </span>
            <b dir="ltr">{money(entry.totalGross)}</b>
          </li>
        ))}
      </ul>
      <div style={{ display: "grid", gridTemplateColumns: "1fr auto", gap: "4px 10px", fontSize: 12.5, borderTop: "1px solid #eef0ea", paddingTop: 8 }}>
        <span style={{ color: "#4a514d" }}>{tx("total")}</span>
        <b dir="ltr">{money(bundle.totalGross)}</b>
        <span style={{ color: "#4a514d" }}>{tx("deposit")}</span>
        <b dir="ltr">{money(bundle.depositAmount)}</b>
        <span style={{ color: "#4a514d" }}>{tx("due")}</span>
        <b dir="ltr" style={{ color: due > 0 ? "#a0661c" : "#3f705a" }}>{money(bundle.depositDue)}</b>
        {pendingDeposit > 0 ? (
          <>
            {/* Services still under review: their share of the deposit is not due yet. */}
            <span style={{ color: "#686c65" }}>{tx("later")}</span>
            <b dir="ltr" style={{ color: "#686c65" }}>{money(pendingDeposit.toFixed(2))}</b>
          </>
        ) : null}
      </div>
      <p style={{ fontSize: 11, color: "#686c65" }}>{bundle.sentAt ? tx("sent") : tx("notSent")}</p>
      <div style={{ display: "flex", gap: 14, flexWrap: "wrap" }}>
        <button type="button" className="a-link-btn" onClick={() => void download()}>
          {tx("pdf")}
        </button>
        {canPay && !open && due > 0 ? (
          <button
            type="button"
            className="a-link-btn"
            onClick={() => {
              // The order page's two-step dialog, like every other payment.
              if (onPay) return onPay();
              setAmount(due > 0 ? decimal(due) : "");
              setMethod("bank_transfer");
              setError("");
              setOpen(true);
            }}
          >
            + {tx("add")}
          </button>
        ) : null}
      </div>
      {canPay && open ? (
        <div style={{ display: "flex", flexDirection: "column", gap: 8, borderTop: "1px solid #eef0ea", paddingTop: 10 }}>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
            <label style={label}>
              {tx("amount")}
              <input style={field} inputMode="decimal" value={amount} onChange={(event) => setAmount(event.target.value)} aria-invalid={error ? true : undefined} />
            </label>
            <label style={label}>
              {tx("method")}
              <select style={field} value={method} onChange={(event) => setMethod(event.target.value as "bank_transfer" | "cash")}>
                <option value="bank_transfer">{tx("m_bank_transfer")}</option>
                <option value="cash">{tx("m_cash")}</option>
              </select>
            </label>
          </div>
          <p style={{ fontSize: 11, color: "#686c65" }}>{tx("hint")}</p>
          {error ? (
            <p role="alert" style={{ fontSize: 11.5, color: "#b0102b", fontWeight: 600 }}>
              {error}
            </p>
          ) : null}
          <div style={{ display: "flex", gap: 8 }}>
            <button
              type="button"
              className="a-btn is-sm"
              disabled={record.isPending}
              onClick={() => {
                const value = parseAmount(amount);
                if (!value) return setError(tx("bad"));
                setError("");
                record.mutate({ amount: value, method });
              }}
            >
              {tx("save")}
            </button>
            <button type="button" className="a-btn is-sm is-ghost" onClick={() => setOpen(false)}>
              {tx("cancel")}
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
