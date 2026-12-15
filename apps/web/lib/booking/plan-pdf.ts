"use client";

import { useState } from "react";

import { useApi } from "@/lib/api";

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000";

export interface PlanPdfRequest {
  locale: string;
  customer?: { name?: string; email?: string };
  text: Record<string, string>;
  blocks: Array<{ title: string; rows: [string, string][]; quoteId?: string; pending?: string[] }>;
}

/**
 * The plan as a PDF from the server (POST /api/quotes/plan-pdf): saved as a
 * file, or printed — the document itself, not the web page around it.
 */
export function usePlanPdf() {
  const { sdk } = useApi();
  const [busy, setBusy] = useState<"" | "save" | "print">("");
  const [failed, setFailed] = useState(false);

  const fetchPdf = async (body: PlanPdfRequest): Promise<Blob> => {
    const post = (token: string) =>
      fetch(`${API_URL}/api/quotes/plan-pdf`, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
        credentials: "include",
        body: JSON.stringify(body),
      });
    let response = await post(sdk.http.getAccessToken());
    if (response.status === 401) {
      const renewed = await sdk.http.renewAccessToken();
      if (renewed) response = await post(renewed);
    }
    if (!response.ok) throw new Error(String(response.status));
    return new Blob([await response.blob()], { type: "application/pdf" });
  };

  const run = async (kind: "save" | "print", body: PlanPdfRequest, fileName: string) => {
    setBusy(kind);
    setFailed(false);
    try {
      const blob = await fetchPdf(body);
      const url = URL.createObjectURL(blob);
      if (kind === "save") {
        const link = document.createElement("a");
        link.href = url;
        link.download = fileName;
        link.click();
      } else {
        // The PDF in a hidden frame, printed from there: the print dialog shows the document.
        const frame = document.createElement("iframe");
        frame.style.cssText = "position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden";
        frame.src = url;
        frame.onload = () => {
          try {
            frame.contentWindow?.focus();
            frame.contentWindow?.print();
          } catch {
            window.open(url, "_blank");
          }
        };
        document.body.appendChild(frame);
        setTimeout(() => frame.remove(), 120_000);
      }
      setTimeout(() => URL.revokeObjectURL(url), 120_000);
    } catch {
      setFailed(true);
    } finally {
      setBusy("");
    }
  };

  return { busy, failed, save: (body: PlanPdfRequest, fileName: string) => run("save", body, fileName), print: (body: PlanPdfRequest, fileName: string) => run("print", body, fileName) };
}
