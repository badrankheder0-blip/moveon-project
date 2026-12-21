"use client";

import { useEffect, useState } from "react";

import { defineText, useText } from "@/lib/admin/text";

import styles from "./orders/orders.module.css";

const TEXT = defineText({
  more: { de: "Weitere {n} anzeigen", en: "Show {n} more", ar: "عرض {n} إضافية", tr: "{n} tane daha göster" },
  count: { de: "{shown} von {total}", en: "{shown} of {total}", ar: "{shown} من {total}", tr: "{shown} / {total}" },
});

/**
 * A long dashboard list drawn a hundred rows at a time: the office sees the
 * newest first, and a page with thousands of customers or invoices stays fast.
 * Starts again at the first rows when the list itself changes (a new filter
 * or search).
 */
export function useShowMore<T>(items: readonly T[], step = 100, resetKey: unknown = items.length) {
  const [limit, setLimit] = useState(step);
  useEffect(() => setLimit(step), [resetKey, step]);
  return {
    shown: items.slice(0, limit),
    more: Math.max(items.length - limit, 0),
    total: items.length,
    showMore: () => setLimit((current) => current + step),
    step,
  };
}

export function ShowMoreButton({ list }: { list: { shown: readonly unknown[]; more: number; total: number; showMore: () => void; step: number } }) {
  const tx = useText(TEXT);
  if (list.more <= 0) return null;
  return (
    <button
      type="button"
      className={styles.loadMore}
      onClick={list.showMore}
      style={{ display: "block", width: "100%", padding: "14px 20px", border: 0, borderTop: "1px solid #f1f1ea", background: "#ffffff", color: "#686c65", fontSize: 12.5, fontWeight: 600 }}
    >
      {tx("more", { n: Math.min(list.more, list.step) })} · {tx("count", { shown: list.shown.length, total: list.total })}
    </button>
  );
}
