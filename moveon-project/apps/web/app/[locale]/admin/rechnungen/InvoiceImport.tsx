"use client";

import { useRef, useState } from "react";

import { useToast } from "@/app/components/admin/AdminShell";
import { downloadFrom } from "@/lib/admin/approvals";
import type { ApprovalAnswer } from "@/lib/admin/approvals";
import { useI18n } from "@/lib/i18n/provider";
import { money } from "@/lib/admin/format";
import { defineText, useText } from "@/lib/admin/text";
import { ApiError, useApi } from "@/lib/api";
import { OFFICE_ACCEPT, OFFICE_FILE_MAX_BYTES, isOfficeName } from "@/app/components/admin/office-files";
import { useInvoiceFiles } from "./invoice-actions";
import type { Invoice } from "./invoice-types";

/**
 * Importing order invoice rows from CSV/Excel or attaching original documents.
 *
 * The file has a column "Auftrag" (the order number, e.g. UP-2026-000001)
 * and, optionally, "Bezahlt am" (the day it was paid, 2026-11-22 or
 * 22.11.2026). Each row issues that order's invoice, and with a paid day marks
 * it paid on that day; a row for an order whose invoice already exists and is
 * unpaid only marks it paid.
 *
 * The file is checked first and shown as a preview: what each row will do, or
 * exactly which lines are wrong (then nothing can be imported). Confirming
 * imports it — straight away for the owner, otherwise as a request the owner
 * approves or rejects. An import is all or nothing.
 */

const TEXT = defineText({
  import: { de: "Rechnungen importieren", en: "Import invoices", ar: "استيراد فواتير", tr: "Fatura içe aktar" },
  template: { de: "Vorlage (Excel)", en: "Template (Excel)", ar: "نموذج الملف (Excel)", tr: "Şablon (Excel)" },
  title: { de: "Rechnungen importieren", en: "Import invoices", ar: "استيراد الفواتير", tr: "Faturaları içe aktar" },
  how: {
    de: "Excel (.xlsx) oder CSV mit „Auftrag“ und optional „Bezahlt am“. Die Aufträge müssen bereits im System existieren. Beträge kommen aus dem Auftrag, nicht aus der Datei. Ein Zahlungsdatum markiert die Rechnung als bezahlt. Prüfen Sie die Vorschau vor dem Bestätigen.",
    en: "Excel (.xlsx) or CSV with “Order” and optional “Paid on”. Orders must already exist in the system. Amounts come from the order, not the file. A payment date marks the invoice as paid. Review the preview before confirming.",
    ar: "ملف Excel (.xlsx) أو CSV فيه «الطلب» و«تاريخ الدفع» اختيارياً. الطلبات يجب أن تكون موجودة بالموقع. المبالغ تؤخذ من الطلب، وليس من الملف. وجود تاريخ دفع يسجّل الفاتورة مدفوعة. راجع المعاينة قبل التأكيد.",
    tr: "“Sipariş” ve isteğe bağlı “Ödeme tarihi” içeren Excel (.xlsx) veya CSV. Siparişler sistemde bulunmalıdır. Tutarlar dosyadan değil siparişten alınır. Ödeme tarihi faturayı ödenmiş işaretler. Onaylamadan önce önizlemeyi kontrol edin.",
  },
  choose: { de: "Datei wählen", en: "Choose file", ar: "اختيار ملف", tr: "Dosya seç" },
  checking: { de: "Datei wird geprüft …", en: "Checking the file …", ar: "جارٍ فحص الملف…", tr: "Dosya kontrol ediliyor…" },
  problems: {
    de: "Die Datei hat Fehler. Es wird nichts importiert, bis alle Zeilen stimmen:",
    en: "The file has problems. Nothing is imported until every line is right:",
    ar: "في الملف أخطاء. لن يُستورد أي شيء حتى تصبح كل الأسطر صحيحة:",
    tr: "Dosyada hatalar var. Tüm satırlar doğru olana kadar hiçbir şey içe aktarılmaz:",
  },
  line: { de: "Zeile {n}", en: "Line {n}", ar: "السطر {n}", tr: "Satır {n}" },
  order: { de: "Auftrag", en: "Order", ar: "الطلب", tr: "Sipariş" },
  customer: { de: "Kunde", en: "Customer", ar: "الزبون", tr: "Müşteri" },
  amount: { de: "Betrag", en: "Amount", ar: "المبلغ", tr: "Tutar" },
  action: { de: "Was passiert", en: "What happens", ar: "ما سيحدث", tr: "Ne olacak" },
  a_issue: { de: "Rechnung ausstellen", en: "Issue the invoice", ar: "إصدار الفاتورة", tr: "Fatura kes" },
  a_issue_paid: { de: "Rechnung ausstellen, bezahlt am {d}", en: "Issue the invoice, paid on {d}", ar: "إصدار الفاتورة وتسجيلها مدفوعة بتاريخ {d}", tr: "Fatura kes, {d} tarihinde ödendi" },
  a_mark_paid: { de: "{n} als bezahlt markieren ({d})", en: "Mark {n} as paid ({d})", ar: "تسجيل {n} كمدفوعة ({d})", tr: "{n} ödendi olarak işaretle ({d})" },
  total: { de: "{n} Zeilen · Summe {t}", en: "{n} rows · total {t}", ar: "{n} صفاً · المجموع {t}", tr: "{n} satır · toplam {t}" },
  confirm: { de: "Importieren", en: "Import", ar: "استيراد", tr: "İçe aktar" },
  confirmAsk: { de: "Zur Freigabe senden", en: "Send for approval", ar: "إرسال للموافقة", tr: "Onaya gönder" },
  askNote: {
    de: "Der Import wird erst nach der Freigabe durch den Inhaber ausgeführt.",
    en: "The import runs only once the owner approves it.",
    ar: "لن يُنفَّذ الاستيراد إلا بعد موافقة المالك.",
    tr: "İçe aktarma ancak sahip onayladığında çalışır.",
  },
  cancel: { de: "Abbrechen", en: "Cancel", ar: "إلغاء", tr: "İptal" },
  done: { de: "{n} Zeilen importiert.", en: "{n} rows imported.", ar: "تم استيراد {n} صفاً.", tr: "{n} satır içe aktarıldı." },
  sent: {
    de: "Import zur Freigabe an den Inhaber gesendet.",
    en: "Import sent to the owner for approval.",
    ar: "أُرسل الاستيراد إلى المالك للموافقة.",
    tr: "İçe aktarma onay için sahibine gönderildi.",
  },
  templateFailed: { de: "Die Vorlage konnte nicht geladen werden.", en: "The template could not be downloaded.", ar: "تعذّر تنزيل النموذج.", tr: "Şablon indirilemedi." },
  failed: { de: "Der Import ist fehlgeschlagen.", en: "The import failed.", ar: "فشل الاستيراد.", tr: "İçe aktarma başarısız oldu." },
  tooBig: { de: "Die Datei ist zu groß (höchstens 10 MB).", en: "The file is too large (at most 10 MB).", ar: "الملف كبير جداً (الحد الأقصى 10 ميغابايت).", tr: "Dosya çok büyük (en fazla 10 MB)." },
  unsupported: { de: "Bitte PDF, Excel (.xlsx, .xls) oder CSV wählen.", en: "Choose PDF, Excel (.xlsx, .xls) or CSV.", ar: "اختر ملف PDF أو Excel (.xlsx، .xls) أو CSV.", tr: "PDF, Excel (.xlsx, .xls) veya CSV seçin." },
  tableMode: { de: "Tabellenzeilen importieren", en: "Import table rows", ar: "استيراد صفوف الجدول", tr: "Tablo satırlarını içe aktar" },
  attachMode: { de: "Originaldatei anhängen", en: "Attach original file", ar: "إرفاق الملف الأصلي", tr: "Orijinal dosyayı ekle" },
  attachHint: {
    de: "PDF- und Excel-Dateien können als Originalbeleg an eine vorhandene Rechnung angehängt werden. Dabei werden keine Beträge ausgelesen, keine neue Rechnung erstellt und keine Zahlung geändert.",
    en: "Attach a PDF or Excel original to an existing invoice. This does not extract amounts, create a new invoice or change any payment.",
    ar: "يمكن إرفاق ملف PDF أو Excel الأصلي بفاتورة موجودة. هذا الخيار لا يستخرج المبالغ، ولا ينشئ فاتورة جديدة، ولا يغيّر أي دفعة.",
    tr: "PDF veya Excel orijinalini mevcut bir faturaya ekleyin. Tutar okunmaz, yeni fatura oluşturulmaz ve ödeme değiştirilmez.",
  },
  invoice: { de: "Rechnung auswählen", en: "Select invoice", ar: "اختر الفاتورة", tr: "Fatura seçin" },
  noInvoices: { de: "Noch keine Rechnung vorhanden. Erstellen Sie zuerst eine Rechnung für den Auftrag.", en: "No invoices yet. Create an invoice for the order first.", ar: "لا توجد فواتير حالياً. أنشئ فاتورة للطلب أولاً.", tr: "Henüz fatura yok. Önce sipariş için bir fatura oluşturun." },
  attached: { de: "Datei an die Rechnung angehängt.", en: "File attached to the invoice.", ar: "تم إرفاق الملف بالفاتورة.", tr: "Dosya faturaya eklendi." },
  paidHeader: { de: "Bezahlt am", en: "Paid on", ar: "تاريخ الدفع", tr: "Ödeme tarihi" },
});

interface PlannedRow {
  line: number;
  reference: string;
  paidAt: string | null;
  customer: string;
  amount: string;
  action: "issue" | "issue_paid" | "mark_paid";
  invoiceNumber: string | null;
}

interface Problem {
  line: number;
  message: string;
}

const BTN = { display: "inline-flex", alignItems: "center", gap: 7, minHeight: 40, padding: "0 14px", border: "1px solid #cfd3cb", borderRadius: 6, background: "#ffffff", color: "#252b28", fontSize: 12, fontWeight: 600, whiteSpace: "nowrap" } as const;

export function InvoiceImport({ onImported }: { onImported: () => void }) {
  const { sdk } = useApi();
  const { locale } = useI18n();
  // The template on the company's Excel template: fill it in, upload it again.
  const downloadTemplate = async () => {
    const done = await downloadFrom(sdk, `/api/invoices/import-template?lang=${locale}`, "mon-rechnungen-import-vorlage.xlsx");
    if (!done.ok) toast(tx("templateFailed"));
  };
  const tx = useText(TEXT);
  const toast = useToast();
  const input = useRef<HTMLInputElement>(null);
  const invoiceFiles = useInvoiceFiles();

  const [file, setFile] = useState<File | null>(null);
  const [mode, setMode] = useState<"table" | "attachment">("table");
  const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [invoiceId, setInvoiceId] = useState("");
  const [plan, setPlan] = useState<{ rows: PlannedRow[]; total: string; needsApproval: boolean } | null>(null);
  const [problems, setProblems] = useState<Problem[]>([]);
  const [busy, setBusy] = useState(false);

  const close = () => {
    setFile(null);
    setPlan(null);
    setProblems([]);
    setInvoiceId("");
  };

  const prepare = async (picked: File, nextMode: "table" | "attachment") => {
    setMode(nextMode);
    setPlan(null);
    setProblems([]);
    setInvoiceId("");
    setBusy(true);
    try {
      if (nextMode === "attachment") {
        setInvoices((await sdk.http.get<{ invoices: Invoice[] }>("/api/invoices")).invoices);
        return;
      }
      const form = new FormData();
      form.append("file", picked);
      form.append("preview", "true");
      const answer = await sdk.http.post<{ plan: PlannedRow[]; total: string; needsApproval: boolean }>("/api/invoices/import", form, { timeoutMs: 120_000 });
      setPlan({ rows: answer.plan, total: answer.total, needsApproval: answer.needsApproval });
    } catch (error) {
      const listed = error instanceof ApiError ? ((error.details as { problems?: Problem[] } | undefined)?.problems ?? null) : null;
      if (listed?.length) setProblems(listed);
      else setProblems([{ line: 0, message: error instanceof ApiError ? error.message : tx("failed") }]);
    } finally {
      setBusy(false);
    }
  };

  const pick = async (picked: File | undefined) => {
    if (!picked || busy) return;
    if (!isOfficeName(picked.name)) { toast(tx("unsupported")); return; }
    if (picked.size > OFFICE_FILE_MAX_BYTES) { toast(tx("tooBig")); return; }
    setFile(picked);
    await prepare(picked, /\.(xlsx|csv)$/i.test(picked.name) ? "table" : "attachment");
  };

  const confirm = async () => {
    if (!file) return;
    setBusy(true);
    try {
      if (mode === "attachment") {
        if (!invoiceId) return;
        if (await invoiceFiles.upload(invoiceId, file)) {
          toast(tx("attached"));
          close();
          onImported();
        }
        return;
      }
      const form = new FormData();
      form.append("file", file);
      const answer = await sdk.http.post<{ imported?: number } & ApprovalAnswer>("/api/invoices/import", form, { timeoutMs: 120_000 });
      toast(answer.approval ? tx("sent") : tx("done", { n: answer.imported ?? 0 }));
      close();
      onImported();
    } catch (error) {
      const listed = error instanceof ApiError ? ((error.details as { problems?: Problem[] } | undefined)?.problems ?? null) : null;
      if (listed?.length) {
        setPlan(null);
        setProblems(listed);
      } else toast(error instanceof ApiError && error.status < 500 ? error.message : tx("failed"));
    } finally {
      setBusy(false);
    }
  };

  const actionText = (row: PlannedRow) =>
    row.action === "issue"
      ? tx("a_issue")
      : row.action === "issue_paid"
        ? tx("a_issue_paid", { d: row.paidAt ?? "" })
        : tx("a_mark_paid", { n: row.invoiceNumber ?? "", d: row.paidAt ?? "" });

  const cell = { padding: "7px 10px", borderBottom: "1px solid #eef0ea", textAlign: "start" as const, fontSize: 12.5 };

  return (
    <>
      <button type="button" disabled={busy} onClick={() => input.current?.click()} style={BTN}>
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M17 8l-5-5-5 5M12 3v12" />
        </svg>
        {tx("import")}
      </button>
      <button type="button" onClick={() => void downloadTemplate()} style={{ ...BTN, border: 0, background: "transparent", color: "#737870", padding: "0 6px" }}>
        {tx("template")}
      </button>
      <input
        ref={input}
        type="file"
        accept={OFFICE_ACCEPT}
        hidden
        onChange={(event) => {
          void pick(event.target.files?.[0]);
          event.target.value = "";
        }}
      />

      {file ? (
        <div onClick={() => { if (!busy) close(); }} style={{ position: "fixed", inset: 0, zIndex: 900, background: "#1d222066", display: "flex", alignItems: "flex-start", justifyContent: "center", padding: "clamp(12px,6vh,64px) 16px", overflowY: "auto" }}>
          <div
            onClick={(event) => event.stopPropagation()}
            role="dialog"
            aria-modal="true"
            aria-label={tx("title")}
            style={{ width: "100%", maxWidth: 760, background: "#ffffff", borderRadius: 16, boxShadow: "0 30px 80px #0000003d", overflow: "hidden" }}
          >
            <div style={{ padding: "16px 20px", borderBottom: "1px solid #eef0ea" }}>
              <h2 style={{ fontSize: 16, fontWeight: 650 }}>{tx("title")}</h2>
              <small style={{ fontSize: 12, color: "#737870" }}>
                <bdi>{file.name}</bdi>
              </small>
            </div>
            <div style={{ padding: "14px 20px", display: "flex", flexDirection: "column", gap: 12, maxHeight: "60vh", overflowY: "auto" }}>
              {/\.(xlsx|csv)$/i.test(file.name) ? <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                <button type="button" style={BTN} aria-pressed={mode === "table"} disabled={busy} onClick={() => void prepare(file, "table")}>{tx("tableMode")}</button>
                <button type="button" style={BTN} aria-pressed={mode === "attachment"} disabled={busy} onClick={() => void prepare(file, "attachment")}>{tx("attachMode")}</button>
              </div> : null}
              <p style={{ margin: 0, fontSize: 12.5, color: "#4a514d", lineHeight: 1.5 }}>{tx(mode === "attachment" ? "attachHint" : "how")}</p>
              {mode === "attachment" && !busy && problems.length === 0 ? invoices.length ? <label style={{ display: "grid", gap: 8, fontSize: 13 }}>
                {tx("invoice")}
                <select value={invoiceId} onChange={(event) => setInvoiceId(event.target.value)} style={{ ...BTN, width: "100%" }}>
                  <option value="">{tx("invoice")}</option>
                  {invoices.map((invoice) => <option key={invoice.id} value={invoice.id}>{invoice.number} · {invoice.customer.name} · {invoice.orderReference}</option>)}
                </select>
              </label> : <p>{tx("noInvoices")}</p> : null}
              {busy && !plan && problems.length === 0 ? <p style={{ margin: 0, fontSize: 13 }}>{tx("checking")}</p> : null}

              {problems.length > 0 ? (
                <div role="alert" className="a-note is-error" style={{ display: "block" }}>
                  <b style={{ display: "block", marginBottom: 6 }}>{tx("problems")}</b>
                  <ul style={{ margin: 0, paddingInlineStart: 18 }}>
                    {problems.map((problem, index) => (
                      <li key={`${problem.line}-${index}`} style={{ fontSize: 12.5 }}>
                        {problem.line ? `${tx("line", { n: problem.line })}: ` : ""}
                        <bdi>{problem.message}</bdi>
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}

              {plan ? (
                <>
                  <table style={{ width: "100%", borderCollapse: "collapse" }}>
                    <thead>
                      <tr style={{ background: "#f5f5f0" }}>
                        <th style={cell}>{tx("order")}</th>
                        <th style={cell}>{tx("customer")}</th>
                        <th style={{ ...cell, textAlign: "end" }}>{tx("amount")}</th>
                        <th style={cell}>{tx("action")}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {plan.rows.map((row) => (
                        <tr key={row.reference}>
                          <td style={cell} dir="ltr">
                            {row.reference}
                          </td>
                          <td style={cell}>
                            <bdi>{row.customer}</bdi>
                          </td>
                          <td style={{ ...cell, textAlign: "end" }} dir="ltr">
                            {money(row.amount)}
                          </td>
                          <td style={cell}>{actionText(row)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  <b style={{ fontSize: 13 }}>{tx("total", { n: plan.rows.length, t: money(plan.total) })}</b>
                  {plan.needsApproval ? <p style={{ margin: 0, fontSize: 12.5, color: "#5c4a00" }}>{tx("askNote")}</p> : null}
                </>
              ) : null}
            </div>
            <div style={{ display: "flex", justifyContent: "flex-end", gap: 10, padding: "12px 20px", borderTop: "1px solid #eef0ea", background: "#fafaf7" }}>
              <button type="button" disabled={busy} onClick={close} style={BTN}>
                {tx("cancel")}
              </button>
              {problems.length > 0 ? (
                <button type="button" onClick={() => input.current?.click()} style={BTN}>
                  {tx("choose")}
                </button>
              ) : null}
              {plan && problems.length === 0 ? (
                <button type="button" disabled={busy} onClick={() => void confirm()} style={{ ...BTN, border: "1px solid #d71635", background: "#d71635", color: "#ffffff" }}>
                  {plan.needsApproval ? tx("confirmAsk") : tx("confirm")}
                </button>
              ) : null}
              {mode === "attachment" && invoiceId && problems.length === 0 ? <button type="button" disabled={busy} onClick={() => void confirm()} style={{ ...BTN, background: "#d71635", color: "#ffffff" }}>{tx("attachMode")}</button> : null}
            </div>
          </div>
        </div>
      ) : null}
    </>
  );
}
