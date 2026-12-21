"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { useToast } from "@/app/components/admin/AdminShell";
import { dateTag, money } from "@/lib/admin/format";
import { defineText, useText } from "@/lib/admin/text";
import { ApiError, useApi } from "@/lib/api";
import { useI18n } from "@/lib/i18n/provider";

/**
 * The money an order has received, and the form the office enters it with:
 * the deposit seen on the bank statement, the cash the team brought back.
 *
 * The server kept this ledger (POST /api/payments/:orderId) but no screen
 * wrote to it, so a deposit could not be entered and an order could not be
 * invoiced before it was done. A staff account whose money work waits for
 * the owner files a request instead (202), which the owner approves under
 * Freigaben.
 */
const TEXT = defineText({
  title: { de: "Zahlungen", en: "Payments", ar: "الدفعات", tr: "Ödemeler" },
  paid: { de: "Bezahlt", en: "Paid", ar: "المدفوع", tr: "Ödenen" },
  open: { de: "Offen", en: "Outstanding", ar: "المتبقي", tr: "Kalan" },
  feeOpen: { de: "Offen (Stornogebühr)", en: "Outstanding (cancellation fee)", ar: "المتبقي (رسوم الإلغاء)", tr: "Kalan (iptal ücreti)" },
  refundDue: { de: "Zu erstatten", en: "To refund", ar: "يجب إعادته", tr: "İade edilecek" },
  depositRow: { de: "Anzahlung laut System", en: "Deposit set by the system", ar: "الدفعة الأولى حسب النظام", tr: "Sisteme göre ön ödeme" },
  none: { de: "Noch keine Zahlung erfasst.", en: "No payment recorded yet.", ar: "لم تُسجَّل أي دفعة بعد.", tr: "Henüz ödeme kaydedilmedi." },
  add: { de: "Zahlung erfassen", en: "Record payment", ar: "تسجيل دفعة", tr: "Ödeme kaydet" },
  amount: { de: "Betrag (€)", en: "Amount (€)", ar: "المبلغ (€)", tr: "Tutar (€)" },
  kind: { de: "Art", en: "Type", ar: "النوع", tr: "Tür" },
  method: { de: "Zahlungsweg", en: "Method", ar: "طريقة الدفع", tr: "Yöntem" },
  reference: { de: "Referenz (optional)", en: "Reference (optional)", ar: "المرجع (اختياري)", tr: "Referans (isteğe bağlı)" },
  k_deposit: { de: "Anzahlung", en: "Deposit", ar: "دفعة أولى", tr: "Ön ödeme" },
  k_balance: { de: "Restzahlung", en: "Balance", ar: "الرصيد المتبقي", tr: "Bakiye" },
  k_refund: { de: "Erstattung", en: "Refund", ar: "استرداد", tr: "İade" },
  m_bank_transfer: { de: "Überweisung", en: "Bank transfer", ar: "تحويل بنكي", tr: "Havale" },
  m_cash: { de: "Bar", en: "Cash", ar: "نقداً", tr: "Nakit" },
  m_card: { de: "Karte", en: "Card", ar: "بطاقة", tr: "Kart" },
  m_online: { de: "Online (Stripe)", en: "Online (Stripe)", ar: "عبر الإنترنت (Stripe)", tr: "Çevrimiçi (Stripe)" },
  save: { de: "Speichern", en: "Save", ar: "حفظ", tr: "Kaydet" },
  cancel: { de: "Abbrechen", en: "Cancel", ar: "إلغاء", tr: "İptal" },
  bad: { de: "Bitte einen Betrag über 0 eingeben, z. B. 125,01.", en: "Enter an amount above 0, e.g. 125.01.", ar: "أدخل مبلغاً أكبر من 0، مثل 125.01.", tr: "0'dan büyük bir tutar girin, ör. 125,01." },
  tooMuch: { de: "Mehr als offen ist ({v}).", en: "More than is outstanding ({v}).", ar: "أكثر من المبلغ المتبقي ({v}).", tr: "Kalan tutardan fazla ({v})." },
  saved: { de: "Zahlung erfasst. Der Kunde erhält eine Quittung per E-Mail.", en: "Payment recorded. The customer gets a receipt by email.", ar: "سُجّلت الدفعة. سيصل الزبون إيصال بالبريد.", tr: "Ödeme kaydedildi. Müşteri e-postayla makbuz alır." },
  requested: { de: "Zur Freigabe an den Inhaber gesendet.", en: "Sent to the owner for approval.", ar: "أُرسلت إلى المالك للموافقة.", tr: "Onay için sahibine gönderildi." },
  failed: { de: "Die Zahlung konnte nicht gespeichert werden.", en: "The payment could not be saved.", ar: "تعذّر حفظ الدفعة.", tr: "Ödeme kaydedilemedi." },
});

interface Entry {
  id: string;
  amount: string;
  kind: "deposit" | "balance" | "refund";
  method: string | null;
  reference: string | null;
  recordedAt: string;
}

interface Ledger {
  totalGross: string;
  paidAmount: string;
  outstanding: string;
  refundDue?: string;
  cancelled?: boolean;
  ledger: Entry[];
}

const card = { background: "#ffffff", border: "1px solid #e3e5de", borderRadius: 12, boxShadow: "0 12px 36px #202a2308" } as const;
const field = { height: 36, padding: "0 9px", border: "1px solid #cfd3cb", borderRadius: 6, background: "#ffffff", color: "#252b28", fontSize: 12.5, width: "100%" } as const;
const label = { display: "flex", flexDirection: "column", gap: 4, fontSize: 11.5, fontWeight: 600, color: "#4a514d" } as const;

/** "125,01" or "125.01" → "125.01"; null when it is not a positive amount. */
function parseAmount(raw: string): string | null {
  const text = raw.trim().replace(/\s/g, "");
  const normal = /,\d{1,2}$/.test(text) ? text.replace(/\./g, "").replace(",", ".") : text.replace(/,/g, "");
  if (!/^\d+(\.\d{1,2})?$/.test(normal)) return null;
  const n = Number(normal);
  return n > 0 ? n.toFixed(2) : null;
}

export function PaymentsPanel({
  orderId,
  depositAmount,
  preferCash,
  canWrite,
  onChanged,
}: {
  orderId: string;
  depositAmount: string;
  preferCash: boolean;
  canWrite: boolean;
  onChanged: () => void;
}) {
  const { sdk } = useApi();
  const { locale } = useI18n();
  const tx = useText(TEXT);
  const toast = useToast();
  const cache = useQueryClient();
  const loc = dateTag(locale);

  const ledger = useQuery({
    queryKey: ["admin", "orders", "payments", orderId],
    queryFn: () => sdk.http.get<Ledger>(`/api/payments/${orderId}`),
  });

  const data = ledger.data;
  const paidC = Math.round(Number(data?.paidAmount ?? 0) * 100);
  const openC = Math.round(Number(data?.outstanding ?? 0) * 100);
  const depositC = Math.round(Number(depositAmount) * 100);
  const refundC = Math.round(Number(data?.refundDue ?? 0) * 100);
  const cancelled = data?.cancelled === true;

  const [open, setOpen] = useState(false);
  const [amount, setAmount] = useState("");
  const [kind, setKind] = useState<Entry["kind"]>("deposit");
  const [method, setMethod] = useState<"bank_transfer" | "cash">("bank_transfer");
  const [reference, setReference] = useState("");
  const [error, setError] = useState("");

  function start() {
    // Suggest what is due next: the deposit if none was paid, else the rest.
    // After a cancellation: refund what was paid above the fee, or take the fee still owed.
    const firstDeposit = !cancelled && paidC === 0 && depositC > 0 && depositC < openC;
    const refund = cancelled && refundC > 0;
    setKind(refund ? "refund" : firstDeposit ? "deposit" : "balance");
    setAmount(((refund ? refundC : firstDeposit ? depositC : Math.max(openC, 0)) / 100).toFixed(2).replace(".", locale === "de" || locale === "tr" ? "," : "."));
    setMethod(preferCash ? "cash" : "bank_transfer");
    setReference("");
    setError("");
    setOpen(true);
  }

  const record = useMutation({
    mutationFn: (body: Record<string, string>) => sdk.http.post<{ approval?: unknown; paidAmount?: string }>(`/api/payments/${orderId}`, body),
    onSuccess: (result) => {
      toast(result.approval ? tx("requested") : tx("saved"));
      setOpen(false);
      void cache.invalidateQueries({ queryKey: ["admin", "orders", "payments", orderId] });
      onChanged();
    },
    onError: (caught) => setError(caught instanceof ApiError && caught.status < 500 ? caught.message : tx("failed")),
  });

  function submit() {
    const value = parseAmount(amount);
    if (!value) return setError(tx("bad"));
    if (kind !== "refund" && Math.round(Number(value) * 100) > openC) return setError(tx("tooMuch", { v: money((openC / 100).toFixed(2)) }));
    setError("");
    record.mutate({ amount: value, kind, method, ...(reference.trim() ? { reference: reference.trim() } : {}) });
  }

  return (
    <div style={{ ...card, padding: "18px 20px", display: "flex", flexDirection: "column", gap: 10 }}>
      <h3 style={{ fontSize: 13.5, fontWeight: 650 }}>{tx("title")}</h3>

      {data ? (
        <>
          {depositC > 0 && !cancelled ? (
            // The deposit as the customer's account shows it, paid or not.
            <div style={{ display: "flex", justifyContent: "space-between", gap: 10, fontSize: 12.5 }}>
              <span style={{ color: "#4a514d" }}>{tx("depositRow")}</span>
              <b dir="ltr">{money(depositAmount)}</b>
            </div>
          ) : null}
          <div style={{ display: "flex", justifyContent: "space-between", gap: 10, fontSize: 12.5 }}>
            <span style={{ color: "#4a514d" }}>{tx("paid")}</span>
            <b dir="ltr" style={{ color: "#3f705a" }}>{money(data.paidAmount)}</b>
          </div>
          <div style={{ display: "flex", justifyContent: "space-between", gap: 10, fontSize: 12.5 }}>
            <span style={{ color: "#4a514d" }}>{tx(cancelled ? "feeOpen" : "open")}</span>
            <b dir="ltr" style={{ color: openC > 0 ? "#a0661c" : "#3f705a" }}>{money(data.outstanding)}</b>
          </div>
          {refundC > 0 ? (
            <div style={{ display: "flex", justifyContent: "space-between", gap: 10, fontSize: 12.5 }}>
              <span style={{ color: "#4a514d" }}>{tx("refundDue")}</span>
              <b dir="ltr" style={{ color: "#d71635" }}>{money(data.refundDue!)}</b>
            </div>
          ) : null}

          {data.ledger.length === 0 ? (
            <p style={{ fontSize: 12, color: "#686c65" }}>{tx("none")}</p>
          ) : (
            <ul style={{ display: "flex", flexDirection: "column", gap: 6, margin: 0, padding: 0, listStyle: "none" }}>
              {data.ledger.map((entry) => (
                <li key={entry.id} style={{ display: "flex", justifyContent: "space-between", gap: 10, fontSize: 12, borderTop: "1px solid #eef0ea", paddingTop: 6 }}>
                  <span>
                    {tx(`k_${entry.kind}` as "k_deposit")}
                    {entry.method ? ` · ${tx(`m_${entry.method}` as "m_cash")}` : ""}
                    <br />
                    <span style={{ color: "#686c65", fontSize: 11 }}>
                      {new Date(entry.recordedAt).toLocaleDateString(loc, { day: "numeric", month: "short", year: "numeric" })}
                      {entry.reference ? ` · ${entry.reference}` : ""}
                    </span>
                  </span>
                  <b dir="ltr" style={{ color: entry.kind === "refund" ? "#d71635" : "#252b28" }}>
                    {/* The ledger stores a refund as a negative amount; the sign is drawn once. */}
                    {entry.kind === "refund" ? "−" : ""}
                    {money(String(Math.abs(Number(entry.amount))))}
                  </b>
                </li>
              ))}
            </ul>
          )}

          {canWrite && !open ? (
            <button type="button" className="a-link-btn" style={{ alignSelf: "flex-start" }} onClick={start}>
              + {tx("add")}
            </button>
          ) : null}

          {canWrite && open ? (
            <div style={{ display: "flex", flexDirection: "column", gap: 8, borderTop: "1px solid #eef0ea", paddingTop: 10 }}>
              <label style={label}>
                {tx("amount")}
                <input style={field} inputMode="decimal" value={amount} onChange={(event) => setAmount(event.target.value)} aria-invalid={error ? true : undefined} />
              </label>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
                <label style={label}>
                  {tx("kind")}
                  <select style={field} value={kind} onChange={(event) => setKind(event.target.value as Entry["kind"])}>
                    <option value="deposit">{tx("k_deposit")}</option>
                    <option value="balance">{tx("k_balance")}</option>
                    <option value="refund">{tx("k_refund")}</option>
                  </select>
                </label>
                <label style={label}>
                  {tx("method")}
                  <select style={field} value={method} onChange={(event) => setMethod(event.target.value as "bank_transfer" | "cash")}>
                    <option value="bank_transfer">{tx("m_bank_transfer")}</option>
                    <option value="cash">{tx("m_cash")}</option>
                  </select>
                </label>
              </div>
              <label style={label}>
                {tx("reference")}
                <input style={field} value={reference} maxLength={120} onChange={(event) => setReference(event.target.value)} />
              </label>
              {error ? (
                <p role="alert" style={{ fontSize: 11.5, color: "#b0102b", fontWeight: 600 }}>
                  {error}
                </p>
              ) : null}
              <div style={{ display: "flex", gap: 8 }}>
                <button type="button" className="a-btn is-sm" disabled={record.isPending} onClick={submit}>
                  {tx("save")}
                </button>
                <button type="button" className="a-btn is-sm is-ghost" onClick={() => setOpen(false)}>
                  {tx("cancel")}
                </button>
              </div>
            </div>
          ) : null}
        </>
      ) : (
        <div className="a-skel" style={{ height: 40 }} />
      )}
    </div>
  );
}
