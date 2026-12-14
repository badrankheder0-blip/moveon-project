"use client";

import { useQueryClient } from "@tanstack/react-query";

import { approvalsKey, type Approval, type ApprovalAnswer } from "@/lib/admin/approvals";
import { defineText, useText } from "@/lib/admin/text";
import { useApi } from "@/lib/api";

type Document = "invoice" | "order" | "quote";

const TEXT = defineText({
  pending: {
    de: "PDF zur Freigabe angefragt. Nach der Freigabe erneut öffnen.",
    en: "PDF approval requested. Open it again after approval.",
    ar: "أُرسل طلب الموافقة على ملف PDF. افتحه مجدداً بعد الموافقة.",
    tr: "PDF onayı istendi. Onaydan sonra yeniden açın.",
  },
  failed: {
    de: "Das PDF konnte nicht geöffnet werden.",
    en: "The PDF could not be opened.",
    ar: "تعذّر فتح ملف PDF.",
    tr: "PDF açılamadı.",
  },
});

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000";

/**
 * The dashboard's "PDF" buttons (order, quote, invoice): the server draws the
 * document on the shared letterhead and it opens in the browser's PDF viewer,
 * where it can be printed or saved. Anyone but the owner needs an approval
 * per document, asked for here when there is none yet.
 */
export function useDocumentExport() {
  const { sdk, user } = useApi();
  const cache = useQueryClient();
  const text = useText(TEXT);

  const fetchPdf = async (path: string): Promise<Blob | "approval"> => {
    const get = (token: string) => fetch(`${API_URL}${path}`, { headers: token ? { Authorization: `Bearer ${token}` } : {}, credentials: "include" });
    let response = await get(sdk.http.getAccessToken());
    if (response.status === 401) {
      const renewed = await sdk.http.renewAccessToken();
      if (renewed) response = await get(renewed);
    }
    if (!response.ok) {
      const body = (await response.json().catch(() => null)) as { error?: { code?: string } } | null;
      if (body?.error?.code === "APPROVAL_REQUIRED") return "approval";
      throw new Error(String(response.status));
    }
    return new Blob([await response.blob()], { type: "application/pdf" });
  };

  /** The document's PDF, or null when it waits for the owner's approval. */
  const load = async (document: Document, id: string): Promise<Blob | null> => {
    const path = `/api/exports/documents/${document}/${id}`;
    if (user?.role !== "super_admin") {
      const { items } = await sdk.http.get<{ items: Approval[] }>("/api/approvals", { scope: "mine" });
      for (const item of items) {
        if (item.kind !== "export.document" || item.status !== "approved" || item.consumedAt || item.payload.document !== document || item.payload.id !== id) continue;
        const pdf = await fetchPdf(`${path}?approvalId=${item.id}`);
        void cache.invalidateQueries({ queryKey: approvalsKey });
        if (pdf !== "approval") return pdf;
      }
    }

    const answer = await sdk.http.post<{ required: boolean } & ApprovalAnswer>("/api/approvals/exports", {
      kind: "export.document",
      params: { document, id },
    });
    void cache.invalidateQueries({ queryKey: approvalsKey });
    if (answer.required) return null;
    const pdf = await fetchPdf(path);
    if (pdf === "approval") return null;
    return pdf;
  };

  /**
   * Opens the PDF in `win` (opened by the click, so it is not a blocked
   * pop-up), or downloads it when there is no window. False while it waits
   * for approval.
   */
  const open = async (document: Document, id: string, win: Window | null, filename = "Dokument.pdf"): Promise<boolean> => {
    const pdf = await load(document, id);
    if (!pdf) return false;
    const url = URL.createObjectURL(pdf);
    if (win && !win.closed) {
      win.location.href = url;
    } else {
      const link = window.document.createElement("a");
      link.href = url;
      link.download = filename;
      link.click();
    }
    setTimeout(() => URL.revokeObjectURL(url), 120_000);
    return true;
  };

  return { load, open, text };
}
