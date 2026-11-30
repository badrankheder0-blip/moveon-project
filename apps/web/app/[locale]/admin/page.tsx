"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";

import { useApi } from "@/lib/api";
import { useI18n } from "@/lib/i18n/provider";

/**
 * `/admin` has no page of its own any more: the overview's figures live on
 * Statistics. The middleware normally redirects before this renders; this is
 * the fallback, sending the user to the first page they may open.
 */
export default function AdminIndexPage() {
  const { can, loading } = useApi();
  const { locale } = useI18n();
  const router = useRouter();

  useEffect(() => {
    if (loading) return;
    const target = can("payments.read") ? "/admin/berichte" : can("orders.read") ? "/admin/auftraege" : "/konto";
    router.replace(`/${locale}${target}`);
  }, [can, loading, locale, router]);

  return null;
}
