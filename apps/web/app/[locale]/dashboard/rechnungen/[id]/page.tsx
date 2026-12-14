"use client";

import { useParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";

import { fetchSigned } from "@/app/components/admin/office-files";
import { useAccountText } from "@/app/components/account/AccountShell";
import { useApi } from "@/lib/api";
import { useI18n } from "@/lib/i18n/provider";

/**
 * Older links to a customer's invoice (e.g. in emails) land here: the invoice
 * opens as the PDF the office sends, in the browser's PDF viewer. The office
 * opens the same document from admin/rechnungen/[id]/druck.
 */
export default function CustomerInvoicePage() {
  const { sdk, user, loading } = useApi();
  const { locale } = useI18n();
  const tx = useAccountText();
  const params = useParams<{ id: string }>();
  const id = params?.id ?? "";
  const started = useRef(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (loading) return;
    if (!user) {
      window.location.replace(`/${locale}/login?next=${encodeURIComponent(window.location.pathname)}`);
      return;
    }
    if (started.current || !id) return;
    started.current = true;
    fetchSigned(sdk, `/api/invoices/mine/${id}/pdf`)
      .then((blob) => window.location.replace(URL.createObjectURL(new Blob([blob], { type: "application/pdf" }))))
      .catch(() => setFailed(true));
  }, [loading, user, id, sdk, locale]);

  return (
    <div style={{ minHeight: "60vh", display: "grid", placeItems: "center", padding: 24, fontFamily: "var(--font-sans, Arial, sans-serif)", color: failed ? "#b7122b" : "#737870" }}>
      {failed ? tx("invoiceDownloadFailed") : "…"}
    </div>
  );
}
