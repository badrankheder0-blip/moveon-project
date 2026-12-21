"use client";

import { useQuery } from "@tanstack/react-query";
import { useParams, useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";

import { defineText, useText } from "@/lib/admin/text";
import { useDocumentExport } from "@/lib/admin/document-export";
import { useApi } from "@/lib/api";
import { LOCALE_META } from "@/lib/i18n/config";
import { useI18n } from "@/lib/i18n/provider";

import type { Invoice } from "../../invoice-types";

/**
 * The Rechnung to print: the server draws it on the shared letterhead
 * (the same PDF the customer gets by email) and it opens here in the
 * browser's PDF viewer, which prints it or saves it. Opening it is an export,
 * so anyone but the owner needs the owner's approval first.
 */

const TEXT = defineText({
  open: { de: "PDF öffnen", en: "Open PDF", ar: "فتح ملف PDF", tr: "PDF'i aç" },
  close: { de: "Schließen", en: "Close", ar: "إغلاق", tr: "Kapat" },
  loading: { de: "Rechnung wird geladen…", en: "Loading the invoice…", ar: "جارٍ تحميل الفاتورة…", tr: "Fatura yükleniyor…" },
  opening: { de: "PDF wird erstellt…", en: "Creating the PDF…", ar: "جارٍ إنشاء ملف PDF…", tr: "PDF oluşturuluyor…" },
  missing: { de: "Diese Rechnung wurde nicht gefunden.", en: "This invoice was not found.", ar: "لم يتم العثور على هذه الفاتورة.", tr: "Bu fatura bulunamadı." },
  noTax: {
    de: "Hinweis: Steuernummer und USt-IdNr. fehlen. Eine Rechnung muss eine davon tragen (Einstellungen).",
    en: "Note: the tax number and the VAT ID are missing. An invoice must carry one of them (Settings).",
    ar: "تنبيه: الرقم الضريبي ورقم ضريبة القيمة المضافة غير موجودين. يجب أن تحمل الفاتورة أحدهما (الإعدادات).",
    tr: "Not: vergi numarası ve KDV kimlik numarası eksik. Faturada bunlardan biri bulunmalıdır (Ayarlar).",
  },
});

const button = { minHeight: 38, padding: "0 16px", borderRadius: 6, fontSize: 13, fontWeight: 600, cursor: "pointer" } as const;

export default function InvoicePrintPage() {
  const { sdk, user, loading, isStaff } = useApi();
  const { locale } = useI18n();
  const tx = useText(TEXT);
  const router = useRouter();
  const params = useParams<{ id: string }>();
  const id = params?.id ?? "";
  const started = useRef(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const documentExport = useDocumentExport();
  const dir = LOCALE_META[locale].dir;

  useEffect(() => {
    if (!loading && !user) router.replace(`/${locale}/login?next=${encodeURIComponent(window.location.pathname)}`);
  }, [loading, user, router, locale]);

  const query = useQuery({
    queryKey: ["invoices", "one", id],
    queryFn: () => sdk.http.get<{ invoice: Invoice }>(`/api/invoices/${id}`),
    enabled: Boolean(user && id),
  });
  const invoice = query.data?.invoice;

  useEffect(() => {
    if (invoice) document.title = `Rechnung ${invoice.number}`;
  }, [invoice]);

  const openPdf = async () => {
    if (!isStaff || busy) return;
    setBusy(true);
    setMessage("");
    try {
      const pdf = await documentExport.load("invoice", id);
      if (!pdf) {
        setMessage(documentExport.text("pending"));
        return;
      }
      // The viewer replaces this page: back returns to the invoices.
      window.location.replace(URL.createObjectURL(pdf));
    } catch {
      setMessage(documentExport.text("failed"));
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    if (!invoice || !isStaff || started.current) return;
    if (new URLSearchParams(window.location.search).get("print") !== "1") return;
    started.current = true;
    void openPdf();
  });

  const seller = invoice?.seller;
  return (
    <div style={{ minHeight: "100vh", background: "#f1f1ea", display: "grid", placeItems: "center", padding: 24 }} dir={dir} lang={locale}>
      <div style={{ width: "min(440px, 100%)", background: "#ffffff", borderRadius: 12, boxShadow: "0 12px 36px #202a2314", padding: 28, display: "flex", flexDirection: "column", gap: 14, fontFamily: "var(--font-sans, Arial, sans-serif)", color: "#252b28" }}>
        <div style={{ height: 4, width: 36, background: "#d71635", borderRadius: 2 }} />
        <strong style={{ fontSize: 18 }}>{invoice ? `Rechnung ${invoice.number}` : query.isError ? tx("missing") : tx("loading")}</strong>
        {busy ? <span style={{ fontSize: 13, color: "#686c65" }}>{tx("opening")}</span> : null}
        {message ? <p role="status" style={{ margin: 0, padding: "10px 12px", borderRadius: 8, background: "#fff1f3", border: "1px solid #f3c9cf", color: "#b7122b", fontSize: 12.5 }}>{message}</p> : null}
        {isStaff && seller && !seller.vatId && !seller.taxNumber ? (
          <p style={{ margin: 0, padding: "10px 12px", borderRadius: 8, background: "#fff8e6", border: "1px solid #f0dca4", color: "#5c4a00", fontSize: 12.5 }}>{tx("noTax")}</p>
        ) : null}
        <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
          <button type="button" onClick={() => window.close()} style={{ ...button, border: "1px solid #cfd3cb", background: "#ffffff", color: "#252b28" }}>
            {tx("close")}
          </button>
          {invoice && isStaff ? (
            <button type="button" disabled={busy} onClick={() => void openPdf()} style={{ ...button, border: "1px solid #d71635", background: "#d71635", color: "#ffffff", opacity: busy ? 0.6 : 1 }}>
              {tx("open")}
            </button>
          ) : null}
        </div>
      </div>
    </div>
  );
}
