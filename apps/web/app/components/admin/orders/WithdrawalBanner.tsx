"use client";

import { useQuery } from "@tanstack/react-query";

import { dateTag } from "@/lib/admin/format";
import { defineText, useText } from "@/lib/admin/text";
import { useApi } from "@/lib/api";
import { useI18n } from "@/lib/i18n/provider";

const TEXT = defineText({
  title: { de: "Widerruf eingegangen", en: "Withdrawal received", ar: "وصل طلب إلغاء العقد", tr: "Cayma beyanı alındı" },
  body: {
    de: "{name} hat den Vertrag am {at} über die Website widerrufen (§ 356a BGB). Bitte prüfen und den Auftrag stornieren bzw. erstatten.",
    en: "{name} withdrew from the contract via the website on {at} (§ 356a BGB). Please check and cancel or refund the order.",
    ar: "ألغى {name} العقد عبر الموقع بتاريخ {at} (§ 356a BGB). يرجى المراجعة وإلغاء الطلب أو استرداد المبلغ.",
    tr: "{name}, {at} tarihinde web sitesi üzerinden sözleşmeden caydı (§ 356a BGB). Lütfen kontrol edip siparişi iptal veya iade edin.",
  },
});

interface Withdrawal {
  id: string;
  name: string;
  receivedAt: string;
}

/** A withdrawal sent for this order, at the top of the page, so nobody acts on the order without seeing it. */
export function WithdrawalBanner({ orderId }: { orderId: string }) {
  const { sdk } = useApi();
  const { locale } = useI18n();
  const tx = useText(TEXT);

  const query = useQuery({
    queryKey: ["admin", "orders", orderId, "withdrawals"],
    queryFn: () => sdk.http.get<{ withdrawals: Withdrawal[] }>(`/api/orders/${orderId}/withdrawals`),
    staleTime: 30_000,
  });

  const latest = query.data?.withdrawals[0];
  if (!latest) return null;

  const at = new Date(latest.receivedAt).toLocaleString(dateTag(locale), { dateStyle: "medium", timeStyle: "short" });
  return (
    <div role="alert" style={{ display: "flex", gap: 14, padding: "14px 16px", border: "1px solid #f3c9cf", borderRadius: 10, background: "#fff6f6" }}>
      <span style={{ width: 38, height: 38, borderRadius: 8, background: "#d71635", color: "#ffffff", display: "grid", placeItems: "center", flex: "none" }}>
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M9 14 4 9l5-5M4 9h11a5 5 0 0 1 0 10h-3" />
        </svg>
      </span>
      <div style={{ display: "flex", flexDirection: "column", gap: 3 }}>
        <b style={{ fontSize: 13.5, fontWeight: 650, color: "#8f0f24" }}>{tx("title")}</b>
        <span style={{ fontSize: 13, color: "#8f0f24", unicodeBidi: "plaintext", textAlign: "start" }}>{tx("body", { name: latest.name, at })}</span>
      </div>
    </div>
  );
}
