"use client";

import { useQueryClient } from "@tanstack/react-query";

import { approvalsKey, type Approval, type ApprovalAnswer } from "@/lib/admin/approvals";
import { defineText, useText } from "@/lib/admin/text";
import { ApiError, useApi } from "@/lib/api";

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

export function useDocumentExport() {
  const { sdk, user } = useApi();
  const cache = useQueryClient();
  const text = useText(TEXT);

  const authorize = async (document: Document, id: string): Promise<boolean> => {
    const path = `/api/exports/documents/${document}/${id}`;
    if (user?.role !== "super_admin") {
      const { items } = await sdk.http.get<{ items: Approval[] }>("/api/approvals", { scope: "mine" });
      for (const item of items) {
        if (item.kind !== "export.document" || item.status !== "approved" || item.consumedAt || item.payload.document !== document || item.payload.id !== id) continue;
        try {
          await sdk.http.get(path, { approvalId: item.id });
          void cache.invalidateQueries({ queryKey: approvalsKey });
          return true;
        } catch (error) {
          if (!(error instanceof ApiError) || error.code !== "APPROVAL_REQUIRED") throw error;
        }
      }
    }

    const answer = await sdk.http.post<{ required: boolean } & ApprovalAnswer>("/api/approvals/exports", {
      kind: "export.document",
      params: { document, id },
    });
    void cache.invalidateQueries({ queryKey: approvalsKey });
    if (answer.required) return false;

    await sdk.http.get(path);
    return true;
  };

  return { authorize, text };
}
