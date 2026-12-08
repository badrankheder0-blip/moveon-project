"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";

import { useToast } from "@/app/components/admin/AdminShell";
import { approvalsKey, downloadFrom, type Approval, type ApprovalAnswer } from "@/lib/admin/approvals";
import { defineText, useText } from "@/lib/admin/text";
import { ApiError, useApi } from "@/lib/api";

import type { Invoice, InvoiceFile } from "./invoice-types";

const TEXT = defineText({
  export: { de: "Export", en: "Export", ar: "تصدير", tr: "Dışa aktar" },
  print: { de: "Druckansicht", en: "Print view", ar: "عرض الطباعة", tr: "Yazdırma görünümü" },
  pdfFile: { de: "PDF-Datei", en: "PDF file", ar: "ملف PDF", tr: "PDF dosyası" },
  excelFile: { de: "Excel-Datei", en: "Excel file", ar: "ملف Excel", tr: "Excel dosyası" },
  pending: { de: "Zur Freigabe angefragt. Nach der Freigabe erneut herunterladen.", en: "Approval requested. Download again once approved.", ar: "أُرسل طلب موافقة. نزّل الملف مجدداً بعد الموافقة.", tr: "Onay istendi. Onaylandıktan sonra tekrar indirin." },
  downloadFailed: { de: "Die Datei konnte nicht heruntergeladen werden.", en: "The file could not be downloaded.", ar: "تعذّر تنزيل الملف.", tr: "Dosya indirilemedi." },
  files: { de: "Dateien", en: "Files", ar: "الملفات", tr: "Dosyalar" },
  filesTitle: { de: "Dateien zur Rechnung {n}", en: "Files of invoice {n}", ar: "ملفات الفاتورة {n}", tr: "{n} faturasının dosyaları" },
  filesHint: { de: "PDF- und Excel-Dateien (xlsx, xls, csv), bis 10 MB je Datei. Sie können beim Senden mitgeschickt werden.", en: "PDF and Excel files (xlsx, xls, csv), up to 10 MB each. They can go out with the invoice email.", ar: "ملفات PDF وExcel (xlsx أو xls أو csv)، حتى عشرة ميغابايت للملف. يمكن إرفاقها عند إرسال الفاتورة.", tr: "PDF ve Excel dosyaları (xlsx, xls, csv), dosya başına 10 MB'a kadar. Fatura e-postasıyla gönderilebilirler." },
  upload: { de: "PDF oder Excel hochladen", en: "Upload PDF or Excel", ar: "رفع ملف PDF أو Excel", tr: "PDF veya Excel yükle" },
  uploading: { de: "Wird hochgeladen …", en: "Uploading…", ar: "جارٍ الرفع…", tr: "Yükleniyor…" },
  noFiles: { de: "Noch keine Dateien.", en: "No files yet.", ar: "لا توجد ملفات بعد.", tr: "Henüz dosya yok." },
  onlyPdfExcel: { de: "Nur PDF- und Excel-Dateien (xlsx, xls, csv) sind möglich.", en: "Only PDF and Excel files (xlsx, xls, csv) can be added.", ar: "يمكن رفع ملفات PDF وExcel فقط (xlsx أو xls أو csv).", tr: "Yalnızca PDF ve Excel dosyaları (xlsx, xls, csv) eklenebilir." },
  tooBig: { de: "Die Datei ist größer als 10 MB.", en: "The file is larger than 10 MB.", ar: "حجم الملف أكبر من عشرة ميغابايت.", tr: "Dosya 10 MB'den büyük." },
  removeQ: { de: "Diese Datei löschen?", en: "Delete this file?", ar: "هل تريد حذف هذا الملف؟", tr: "Bu dosya silinsin mi?" },
  remove: { de: "Datei entfernen", en: "Remove file", ar: "حذف الملف", tr: "Dosyayı kaldır" },
  close: { de: "Schließen", en: "Close", ar: "إغلاق", tr: "Kapat" },
  failed: { de: "Das hat nicht geklappt. Bitte erneut versuchen.", en: "That didn’t work. Please try again.", ar: "لم تنجح العملية. حاول مرة أخرى.", tr: "Bu işe yaramadı. Lütfen tekrar deneyin." },
  sendTitle: { de: "Rechnung {n} senden", en: "Send invoice {n}", ar: "إرسال الفاتورة {n}", tr: "{n} faturasını gönder" },
  sendTo: { de: "An", en: "To", ar: "إلى", tr: "Alıcı" },
  attachments: { de: "Anhänge", en: "Attachments", ar: "المرفقات", tr: "Ekler" },
  attachHint: { de: "Alles ist angehakt. Entfernen Sie den Haken bei Dateien, die nicht mitgehen sollen.", en: "Everything is ticked. Untick any file that should not go out.", ar: "كل الملفات محددة. أزل التحديد عن أي ملف لا تريد إرساله.", tr: "Her şey işaretli. Gönderilmemesi gereken dosyaların işaretini kaldırın." },
  invoicePdf: { de: "Die Rechnung als PDF", en: "The invoice as PDF", ar: "الفاتورة كملف PDF", tr: "Fatura PDF olarak" },
  ownFiles: { de: "Dateien der Rechnung", en: "Invoice files", ar: "ملفات الفاتورة", tr: "Fatura dosyaları" },
  quoteFiles: { de: "Dateien aus Angebot {n}", en: "Files from quote {n}", ar: "ملفات من العرض {n}", tr: "{n} teklifinden dosyalar" },
  noAttachments: { de: "Ohne Anhang", en: "No attachment", ar: "بدون مرفقات", tr: "Ek yok" },
  totalSize: { de: "Zusammen {size}", en: "Together {size}", ar: "المجموع {size}", tr: "Toplam {size}" },
  tooLarge: { de: "Zusammen größer als 20 MB. Bitte einige Dateien abwählen.", en: "Larger than 20 MB together. Untick some files.", ar: "حجم المرفقات معاً أكبر من عشرين ميغابايت. أزل تحديد بعض الملفات.", tr: "Toplamı 20 MB'den büyük. Bazı dosyaların işaretini kaldırın." },
  send: { de: "Jetzt senden", en: "Send now", ar: "إرسال الآن", tr: "Şimdi gönder" },
  cancel: { de: "Abbrechen", en: "Cancel", ar: "إلغاء", tr: "İptal" },
  loading: { de: "Wird geladen …", en: "Loading…", ar: "جارٍ التحميل…", tr: "Yükleniyor…" },
});

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000";
const FILE_MAX_BYTES = 10 * 1024 * 1024;
const ATTACH_MAX_BYTES = 20 * 1024 * 1024;
const ACCEPT = "application/pdf,.pdf,.xlsx,.xls,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel,text/csv";

export const sizeOf = (bytes: number) => (bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`);
const isPdf = (file: { contentType: string; name: string }) => file.contentType === "application/pdf" || /\.pdf$/i.test(file.name);
const allowed = (name: string) => /\.(pdf|xlsx|xls|csv)$/i.test(name);

const btn: CSSProperties = { display: "inline-flex", alignItems: "center", gap: 6, minHeight: 32, padding: "0 11px", border: "1px solid #cfd3cb", borderRadius: 6, background: "#ffffff", color: "#252b28", fontSize: 11.5, fontWeight: 600, whiteSpace: "nowrap" };

function Svg({ d, size = 14 }: { d: string; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={d} />
    </svg>
  );
}

const DOC = "M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8zM14 2v6h6";
const SHEET = "M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8zM14 2v6h6M8 13h8M8 17h8M12 11v8";

function saveBlob(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

export async function fetchSigned(sdk: ReturnType<typeof useApi>["sdk"], path: string): Promise<Blob> {
  const get = (token: string) => fetch(`${API_URL}${path}`, { headers: token ? { Authorization: `Bearer ${token}` } : {}, credentials: "include" });
  let response = await get(sdk.http.getAccessToken());
  if (response.status === 401) {
    const renewed = await sdk.http.renewAccessToken();
    if (renewed) response = await get(renewed);
  }
  if (!response.ok) throw new Error(String(response.status));
  return response.blob();
}

export function useInvoiceExport() {
  const { sdk, user } = useApi();
  const cache = useQueryClient();
  const toast = useToast();
  const tx = useText(TEXT);

  return async (invoice: Pick<Invoice, "id" | "number">, format: "pdf" | "xlsx") => {
    const name = `Rechnung_${invoice.number}.${format}`;
    const path = `/api/invoices/${invoice.id}/export?format=${format}`;
    try {
      if (user?.role !== "super_admin") {
        const { items } = await sdk.http.get<{ items: Approval[] }>("/api/approvals", { scope: "mine" });
        const ready = items.find((item) => item.kind === "export.document" && item.status === "approved" && !item.consumedAt && item.payload.document === "invoice" && item.payload.id === invoice.id);
        if (ready) {
          const done = await downloadFrom(sdk, `${path}&approvalId=${ready.id}`, name);
          void cache.invalidateQueries({ queryKey: approvalsKey });
          if (done.ok) return;
        }
      }
      const answer = await sdk.http.post<{ required: boolean } & ApprovalAnswer>("/api/approvals/exports", { kind: "export.document", params: { document: "invoice", id: invoice.id } });
      void cache.invalidateQueries({ queryKey: approvalsKey });
      if (answer.required) {
        toast(tx("pending"));
        return;
      }
      const done = await downloadFrom(sdk, path, name);
      if (!done.ok) throw new Error(String(done.status));
    } catch {
      toast(tx("downloadFailed"));
    }
  };
}

export function ExportMenu({ invoice, onPrint }: { invoice: Pick<Invoice, "id" | "number">; onPrint: () => void }) {
  const tx = useText(TEXT);
  const download = useInvoiceExport();
  const [open, setOpen] = useState(false);
  const host = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const close = (event: MouseEvent) => {
      if (!host.current?.contains(event.target as Node)) setOpen(false);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", escape);
    };
  }, [open]);

  const item = (label: string, icon: string, run: () => void) => (
    <button
      type="button"
      role="menuitem"
      onClick={() => {
        setOpen(false);
        run();
      }}
      style={{ display: "flex", alignItems: "center", gap: 9, width: "100%", padding: "9px 10px", border: 0, borderRadius: 6, background: "transparent", color: "#252b28", fontSize: 12.5, fontWeight: 600, textAlign: "start" }}
    >
      <Svg d={icon} />
      {label}
    </button>
  );

  return (
    <div ref={host} style={{ position: "relative" }}>
      <button type="button" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((value) => !value)} style={btn}>
        {tx("export")}
        <Svg d="M6 9l6 6 6-6" size={12} />
      </button>
      {open ? (
        <div role="menu" style={{ position: "absolute", insetInlineEnd: 0, top: "calc(100% + 4px)", zIndex: 30, width: 190, padding: 4, background: "#ffffff", border: "1px solid #e3e5de", borderRadius: 8, boxShadow: "0 16px 40px #202a231f" }}>
          {item(tx("pdfFile"), DOC, () => void download(invoice, "pdf"))}
          {item(tx("excelFile"), SHEET, () => void download(invoice, "xlsx"))}
          {item(tx("print"), "M6 9V3h12v6M6 18H4v-7h16v7h-2M7 14h10v7H7z", onPrint)}
        </div>
      ) : null}
    </div>
  );
}

function Modal({ title, onClose, children, foot }: { title: string; onClose: () => void; children: ReactNode; foot: ReactNode }) {
  useEffect(() => {
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    document.addEventListener("keydown", escape);
    return () => document.removeEventListener("keydown", escape);
  }, [onClose]);
  return (
    <div className="a-modal-bg" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
      <div className="a-modal" role="dialog" aria-modal="true" aria-label={title} style={{ width: "min(620px, 100%)" }}>
        <h2>{title}</h2>
        {children}
        <div className="a-modal-foot">{foot}</div>
      </div>
    </div>
  );
}

export function useInvoiceFiles() {
  const { sdk } = useApi();
  const toast = useToast();
  const tx = useText(TEXT);
  const open = async (invoiceId: string, file: InvoiceFile) => {
    try {
      const blob = await fetchSigned(sdk, `/api/invoices/${invoiceId}/files/${file.id}`);
      if (isPdf(file)) {
        const url = URL.createObjectURL(new Blob([blob], { type: "application/pdf" }));
        const win = window.open(url, "_blank");
        if (!win) saveBlob(blob, file.name);
        setTimeout(() => URL.revokeObjectURL(url), 60_000);
      } else {
        saveBlob(blob, file.name);
      }
    } catch {
      toast(tx("downloadFailed"));
    }
  };
  const upload = async (invoiceId: string, file: File): Promise<InvoiceFile[] | null> => {
    if (!allowed(file.name)) {
      toast(tx("onlyPdfExcel"));
      return null;
    }
    if (file.size > FILE_MAX_BYTES) {
      toast(tx("tooBig"));
      return null;
    }
    try {
      const form = new FormData();
      form.append("file", file);
      return (await sdk.http.post<{ files: InvoiceFile[] }>(`/api/invoices/${invoiceId}/files`, form, { timeoutMs: 120_000 })).files;
    } catch (error) {
      toast(error instanceof ApiError && error.status === 413 ? tx("tooBig") : error instanceof ApiError && error.status === 422 ? tx("onlyPdfExcel") : tx("failed"));
      return null;
    }
  };
  return { open, upload };
}

export function FileRow({ file, onOpen, onRemove }: { file: { name: string; contentType: string; bytes: number }; onOpen?: () => void; onRemove?: () => void }) {
  const tx = useText(TEXT);
  const pdf = isPdf(file);
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "9px 11px", border: "1px solid #eceee9", borderRadius: 8, background: "#ffffff" }}>
      <span style={{ width: 30, height: 30, borderRadius: 7, background: pdf ? "#fff1f3" : "#edf5ed", color: pdf ? "#d71635" : "#2f7a4f", display: "grid", placeItems: "center", flex: "none" }}>
        <Svg d={pdf ? DOC : SHEET} size={15} />
      </span>
      {onOpen ? (
        <button type="button" onClick={onOpen} style={{ flex: 1, minWidth: 0, padding: 0, border: 0, background: "transparent", textAlign: "start", color: "#252b28", fontSize: 12.5, fontWeight: 600, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
          <bdi>{file.name}</bdi>
        </button>
      ) : (
        <span style={{ flex: 1, minWidth: 0, fontSize: 12.5, fontWeight: 600, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
          <bdi>{file.name}</bdi>
        </span>
      )}
      {file.bytes > 0 ? (
        <small style={{ color: "#92958e", fontSize: 11, flex: "none" }}>
          <bdi>{sizeOf(file.bytes)}</bdi>
        </small>
      ) : null}
      {onRemove ? (
        <button type="button" aria-label={tx("remove")} onClick={onRemove} style={{ width: 28, height: 28, display: "grid", placeItems: "center", border: 0, borderRadius: 6, background: "transparent", color: "#92958e", padding: 0, flex: "none" }}>
          <Svg d="M6 6l12 12M18 6L6 18" />
        </button>
      ) : null}
    </div>
  );
}

export function FilesDialog({ invoice, canWrite, onClose, onChanged }: { invoice: Invoice; canWrite: boolean; onClose: () => void; onChanged: () => void }) {
  const { sdk } = useApi();
  const tx = useText(TEXT);
  const toast = useToast();
  const files = useInvoiceFiles();
  const [list, setList] = useState<InvoiceFile[]>(invoice.files ?? []);
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  const add = async (picked: FileList | null) => {
    if (!picked?.length) return;
    setBusy(true);
    for (const file of Array.from(picked)) {
      const next = await files.upload(invoice.id, file);
      if (next) setList(next);
    }
    setBusy(false);
    onChanged();
  };
  const remove = async (file: InvoiceFile) => {
    if (!window.confirm(tx("removeQ"))) return;
    try {
      setList((await sdk.http.delete<{ files: InvoiceFile[] }>(`/api/invoices/${invoice.id}/files/${file.id}`)).files);
      onChanged();
    } catch {
      toast(tx("failed"));
    }
  };

  return (
    <Modal
      title={tx("filesTitle", { n: invoice.number })}
      onClose={onClose}
      foot={
        <button type="button" onClick={onClose} style={{ ...btn, minHeight: 38, padding: "0 16px" }}>
          {tx("close")}
        </button>
      }
    >
      <p style={{ fontSize: 12.5, color: "#737870" }}>{tx("filesHint")}</p>
      {canWrite ? (
        <>
          <input ref={input} type="file" accept={ACCEPT} multiple hidden onChange={(event) => {
            const picked = event.target.files;
            void add(picked).finally(() => {
              if (input.current) input.current.value = "";
            });
          }} />
          <button type="button" disabled={busy} onClick={() => input.current?.click()} style={{ ...btn, alignSelf: "flex-start", minHeight: 38, padding: "0 14px", border: "1px solid #d71635", color: "#b7122b" }}>
            <Svg d="M12 16V4M7 9l5-5 5 5M4 20h16" />
            {busy ? tx("uploading") : tx("upload")}
          </button>
        </>
      ) : null}
      <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        {list.length === 0 ? <p style={{ padding: 14, border: "1px dashed #cfd3cb", borderRadius: 8, textAlign: "center", color: "#92958e", fontSize: 12.5 }}>{tx("noFiles")}</p> : null}
        {list.map((file) => (
          <FileRow key={file.id} file={file} onOpen={() => void files.open(invoice.id, file)} {...(canWrite ? { onRemove: () => void remove(file) } : {})} />
        ))}
      </div>
    </Modal>
  );
}

interface AttachmentList {
  pdf: string;
  files: InvoiceFile[];
  quote: { id: string; number: string; files: (InvoiceFile & { kind: string })[] } | null;
}

export interface SendChoice {
  attachPdf: boolean;
  files: { source: "invoice" | "quote"; id: string }[];
}

export function SendDialog({ invoice, busy, onClose, onSend }: { invoice: Invoice; busy: boolean; onClose: () => void; onSend: (choice: SendChoice) => void }) {
  const { sdk } = useApi();
  const tx = useText(TEXT);
  const list = useQuery({
    queryKey: ["invoices", "attachments", invoice.id],
    queryFn: () => sdk.http.get<AttachmentList>(`/api/invoices/${invoice.id}/attachments`),
  });
  const [pdf, setPdf] = useState(true);
  const [off, setOff] = useState<Set<string>>(() => new Set());

  const data = list.data;
  const all = data ? [...data.files.map((file) => ({ ...file, source: "invoice" as const })), ...(data.quote?.files ?? []).map((file) => ({ ...file, source: "quote" as const }))] : [];
  const chosen = all.filter((file) => !off.has(`${file.source}:${file.id}`));
  const size = chosen.reduce((sum, file) => sum + file.bytes, 0) + (pdf ? 60 * 1024 : 0);
  const toggle = (key: string) =>
    setOff((current) => {
      const next = new Set(current);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });

  const check = (key: string, checked: boolean, onChange: () => void, file: { name: string; contentType: string; bytes: number }) => (
    <label key={key} style={{ display: "flex", alignItems: "center", gap: 10 }}>
      <input type="checkbox" checked={checked} onChange={onChange} style={{ width: 17, height: 17, flex: "none" }} />
      <span style={{ flex: 1, minWidth: 0, opacity: checked ? 1 : 0.55 }}>
        <FileRow file={file} />
      </span>
    </label>
  );

  return (
    <Modal
      title={tx("sendTitle", { n: invoice.number })}
      onClose={onClose}
      foot={
        <>
          <button type="button" onClick={onClose} style={{ ...btn, minHeight: 38, padding: "0 16px" }}>
            {tx("cancel")}
          </button>
          <button
            type="button"
            disabled={busy || !data || size > ATTACH_MAX_BYTES}
            onClick={() => onSend({ attachPdf: pdf, files: chosen.map((file) => ({ source: file.source, id: file.id })) })}
            style={{ ...btn, minHeight: 38, padding: "0 18px", border: "1px solid #d71635", background: "#d71635", color: "#ffffff" }}
          >
            <Svg d="M22 2L11 13M22 2l-7 20-4-9-9-4z" />
            {tx("send")}
          </button>
        </>
      }
    >
      <div style={{ display: "flex", gap: 8, fontSize: 13 }}>
        <span style={{ color: "#737870" }}>{tx("sendTo")}</span>
        <b>
          <bdi>{invoice.customer.email}</bdi>
        </b>
      </div>
      <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
        <b style={{ fontSize: 13.5 }}>{tx("attachments")}</b>
        <small style={{ fontSize: 12, color: "#737870" }}>{tx("attachHint")}</small>
      </div>
      {!data ? (
        <p style={{ color: "#737870", fontSize: 12.5 }}>{list.isError ? tx("failed") : tx("loading")}</p>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
            <small style={{ fontSize: 11.5, fontWeight: 650, color: "#4a514d" }}>{tx("invoicePdf")}</small>
            {check("pdf", pdf, () => setPdf((value) => !value), { name: data.pdf, contentType: "application/pdf", bytes: 0 })}
          </div>
          {data.files.length ? (
            <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
              <small style={{ fontSize: 11.5, fontWeight: 650, color: "#4a514d" }}>{tx("ownFiles")}</small>
              {data.files.map((file) => check(`invoice:${file.id}`, !off.has(`invoice:${file.id}`), () => toggle(`invoice:${file.id}`), file))}
            </div>
          ) : null}
          {data.quote && data.quote.files.length ? (
            <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
              <small style={{ fontSize: 11.5, fontWeight: 650, color: "#4a514d" }}>{tx("quoteFiles", { n: data.quote.number })}</small>
              {data.quote.files.map((file) => check(`quote:${file.id}`, !off.has(`quote:${file.id}`), () => toggle(`quote:${file.id}`), file))}
            </div>
          ) : null}
          <small style={{ fontSize: 12, color: size > ATTACH_MAX_BYTES ? "#b7122b" : "#737870" }}>
            {!pdf && chosen.length === 0 ? tx("noAttachments") : size > ATTACH_MAX_BYTES ? tx("tooLarge") : tx("totalSize", { size: sizeOf(size) })}
          </small>
        </div>
      )}
    </Modal>
  );
}
