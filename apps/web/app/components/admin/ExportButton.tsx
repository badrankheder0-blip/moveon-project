"use client";

import { useState } from "react";

import { useToast } from "@/app/components/admin/AdminShell";
import { csvNumber, downloadCsv, listPrintHtml } from "@/app/components/admin/orders/print";
import { useMyApprovals, type Approval, type ApprovalAnswer } from "@/lib/admin/approvals";
import { dateTag, dayKey, money } from "@/lib/admin/format";
import { defineText, useText } from "@/lib/admin/text";
import { useApi } from "@/lib/api";
import { LOCALE_META } from "@/lib/i18n/config";
import { useI18n } from "@/lib/i18n/provider";
import { useSiteSettings } from "@/lib/site/useSiteSettings";

/**
 * The Export button every dashboard table carries: Excel (a CSV the way German
 * Excel opens it) or PDF (a printable page), of exactly what the table's
 * filters show.
 *
 * Every export by anyone but the owner waits for the owner's approval: the
 * first click files the request ("sent for approval"); once the owner says
 * yes, the button offers the approved export to download — once, with the
 * filters the owner approved. The owner downloads straight away. Every export
 * is written to the audit log by the server.
 *
 *     <ExportButton dataset="customers" filters={{ search }} title={tx("title")} />
 *
 * `dataset` is a key of the API's export table list (apps/api/src/modules/exports/datasets.ts).
 */

const TEXT = defineText({
  excel: { de: "Excel", en: "Excel", ar: "Excel", tr: "Excel" },
  pdf: { de: "PDF", en: "PDF", ar: "PDF", tr: "PDF" },
  export: { de: "Exportieren", en: "Export", ar: "تصدير", tr: "Dışa aktar" },
  sent: {
    de: "Export zur Freigabe an den Inhaber gesendet. Nach der Freigabe können Sie ihn hier herunterladen.",
    en: "Export sent to the owner for approval. Once approved, you can download it here.",
    ar: "أُرسل طلب التصدير إلى المالك للموافقة. بعد الموافقة يمكنك تنزيله من هنا.",
    tr: "Dışa aktarma onay için sahibine gönderildi. Onaylandıktan sonra buradan indirebilirsiniz.",
  },
  waiting: { de: "Export wartet auf Freigabe", en: "Export waiting for approval", ar: "التصدير بانتظار الموافقة", tr: "Dışa aktarma onay bekliyor" },
  approved: { de: "Freigegebenen Export herunterladen", en: "Download approved export", ar: "تنزيل التصدير الموافق عليه", tr: "Onaylanan dışa aktarmayı indir" },
  failed: { de: "Der Export ist fehlgeschlagen.", en: "The export failed.", ar: "فشل التصدير.", tr: "Dışa aktarma başarısız oldu." },
  popup: { de: "Bitte Pop-ups erlauben, um das PDF zu öffnen.", en: "Please allow pop-ups to open the PDF.", ar: "يرجى السماح بالنوافذ المنبثقة لفتح ملف PDF.", tr: "PDF'i açmak için lütfen açılır pencerelere izin verin." },
  truncated: {
    de: "Die Datei enthält die ersten 10.000 Zeilen. Grenzen Sie die Filter ein, um alle zu erhalten.",
    en: "The file holds the first 10,000 rows. Narrow the filters to get them all.",
    ar: "يحتوي الملف على أول 10٬000 صف فقط. ضيّق الفلاتر للحصول عليها كلها.",
    tr: "Dosya ilk 10.000 satırı içerir. Hepsini almak için filtreleri daraltın.",
  },
  rows: { de: "{n} Zeilen · Stand {d}", en: "{n} rows · as of {d}", ar: "{n} صف · حتى {d}", tr: "{n} satır · {d} itibarıyla" },
});

interface ExportColumn {
  key: string;
  label: string;
  type: "text" | "money" | "number" | "date" | "datetime";
}

interface ExportAnswer {
  page: string;
  columns: ExportColumn[];
  rows: Record<string, string | number | null>[];
  truncated: boolean;
}

type Format = "excel" | "pdf";

const BTN = {
  display: "inline-flex",
  alignItems: "center",
  gap: 7,
  minHeight: 38,
  padding: "0 13px",
  border: "1px solid #cfd3cb",
  borderRadius: 6,
  background: "#ffffff",
  color: "#252b28",
  fontSize: 12,
  fontWeight: 600,
  whiteSpace: "nowrap",
} as const;

const DOWNLOAD = "M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3";

export function ExportButton({
  dataset,
  filters = {},
  title,
  fileName,
  disabled = false,
}: {
  dataset: string;
  /** The table's current filters, as the API's dataset takes them. */
  filters?: Record<string, unknown>;
  /** The heading of the PDF. */
  title: string;
  /** The file name without date and extension; the dataset's key when absent. */
  fileName?: string;
  disabled?: boolean;
}) {
  const { sdk, user } = useApi();
  const { locale } = useI18n();
  const tx = useText(TEXT);
  const toast = useToast();
  const site = useSiteSettings();
  const [busy, setBusy] = useState(false);
  const owner = user?.role === "super_admin";
  const mine = useMyApprovals(!owner);

  const ours = (mine.data?.items ?? []).filter((item) => item.kind === "export.data" && item.payload.dataset === dataset);
  const approved = ours.find((item) => item.status === "approved" && !item.consumedAt);
  const waiting = ours.some((item) => item.status === "pending");

  const loc = dateTag(locale);
  const show = (value: string | number | null, column: ExportColumn): string => {
    if (value === null || value === undefined || value === "") return "";
    switch (column.type) {
      case "money":
        return money(value);
      case "number":
        return String(value);
      case "date":
        return new Date(`${value}T12:00:00`).toLocaleDateString(loc, { day: "2-digit", month: "2-digit", year: "numeric" });
      case "datetime":
        return new Date(String(value)).toLocaleString(loc, { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
      default:
        return String(value);
    }
  };
  const forExcel = (value: string | number | null, column: ExportColumn): string | number => {
    if (value === null || value === undefined) return "";
    if (column.type === "money" || (column.type === "number" && typeof value === "number" && !Number.isInteger(value))) return csvNumber(value);
    if (column.type === "date" || column.type === "datetime") return show(value, column);
    return value;
  };

  /** Fetches the rows (with the approval when there is one) and draws the file. */
  const produce = async (format: Format, useFilters: Record<string, unknown>, approval: Approval | null, win: Window | null) => {
    const answer = await sdk.http.get<ExportAnswer>(`/api/exports/${dataset}`, {
      format,
      filters: JSON.stringify(useFilters),
      lang: locale,
      ...(approval ? { approvalId: approval.id } : {}),
    });
    if (answer.truncated) toast(tx("truncated"));
    const base = `mon-${fileName ?? dataset}-${dayKey(new Date())}`;

    if (format === "excel") {
      downloadCsv(`${base}.csv`, [answer.columns.map((c) => c.label), ...answer.rows.map((row) => answer.columns.map((c) => forExcel(row[c.key] ?? null, c)))]);
      return;
    }

    const html = listPrintHtml({
      dir: LOCALE_META[locale].dir === "rtl" ? "rtl" : "ltr",
      lang: locale,
      logo: new URL(site.logo, window.location.href).href,
      title,
      sub: tx("rows", { n: answer.rows.length, d: new Date().toLocaleString(loc, { day: "numeric", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit" }) }),
      head: answer.columns.map((c) => c.label),
      numeric: answer.columns.flatMap((c, i) => (c.type === "money" || c.type === "number" ? [i] : [])),
      rows: answer.rows.map((row) => answer.columns.map((c) => show(row[c.key] ?? null, c))),
    });
    if (!win) {
      toast(tx("popup"));
      return;
    }
    win.document.write(html);
    win.document.close();
  };

  const run = async (format: Format) => {
    // Opened before anything is awaited: a window opened later counts as a pop-up.
    const win = format === "pdf" ? window.open("", "_blank") : null;
    setBusy(true);
    try {
      const asked = await sdk.http.post<{ required: boolean } & ApprovalAnswer>("/api/approvals/exports", {
        kind: "export.data",
        params: { dataset, format, filters },
      });
      if (asked.required) {
        win?.close();
        void mine.refetch();
        toast(tx("sent"));
        return;
      }
      await produce(format, filters, null, win);
    } catch {
      win?.close();
      toast(tx("failed"));
    } finally {
      setBusy(false);
    }
  };

  const downloadApproved = async (approval: Approval) => {
    const format = approval.payload.format === "pdf" ? "pdf" : "excel";
    const win = format === "pdf" ? window.open("", "_blank") : null;
    setBusy(true);
    try {
      // The filters the owner approved, exactly: the server compares them.
      await produce(format, (approval.payload.filters as Record<string, unknown>) ?? {}, approval, win);
    } catch {
      win?.close();
      toast(tx("failed"));
    } finally {
      setBusy(false);
      void mine.refetch();
    }
  };

  return (
    <div style={{ display: "inline-flex", gap: 6, flexWrap: "wrap", alignItems: "center" }} role="group" aria-label={tx("export")}>
      {approved ? (
        <button type="button" disabled={busy} onClick={() => void downloadApproved(approved)} style={{ ...BTN, border: "1px solid #3f705a", background: "#3f705a", color: "#ffffff" }}>
          <Icon />
          {tx("approved")}
        </button>
      ) : null}
      {waiting && !approved ? (
        <span style={{ display: "inline-flex", alignItems: "center", gap: 6, padding: "5px 10px", borderRadius: 999, background: "#fbf4e4", color: "#5c4a00", fontSize: 11, fontWeight: 650 }}>
          <i style={{ display: "block", width: 6, height: 6, borderRadius: "50%", background: "#ffcb08" }} />
          {tx("waiting")}
        </span>
      ) : null}
      <button type="button" disabled={busy || disabled} onClick={() => void run("excel")} style={BTN} title={`${tx("export")} · ${tx("excel")}`}>
        <Icon />
        {tx("excel")}
      </button>
      <button type="button" disabled={busy || disabled} onClick={() => void run("pdf")} style={BTN} title={`${tx("export")} · ${tx("pdf")}`}>
        <Icon />
        {tx("pdf")}
      </button>
    </div>
  );
}

function Icon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={DOWNLOAD} />
    </svg>
  );
}
