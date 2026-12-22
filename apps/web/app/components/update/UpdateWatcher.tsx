"use client";

import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";

import { BUILD } from "@/lib/build";
import { useI18n } from "@/lib/i18n/provider";

const EVERY_MS = 5 * 60_000;

/**
 * Notices that a newer release is live than the one this tab runs.
 *
 * A dashboard or a half-filled booking stays open for days; without this it
 * kept running the old code, with bugs long since fixed. Coming back to the
 * tab with nothing typed, the page simply loads again. When something was
 * typed the person decides: a small bar offers the reload. (Moving to
 * another page needs no help: Next loads that one fresh by itself.)
 */
export function UpdateWatcher() {
  const { t } = useI18n();
  const pathname = usePathname();
  const [newer, setNewer] = useState(false);
  const typed = useRef(false);

  useEffect(() => {
    typed.current = false;
  }, [pathname]);

  useEffect(() => {
    if (BUILD === "dev" || window.self !== window.top) return;
    let last = Date.now();

    const check = async (returning: boolean) => {
      last = Date.now();
      try {
        const response = await fetch("/version.json", { cache: "no-store" });
        if (!response.ok) return;
        const { build } = (await response.json()) as { build?: string };
        if (!build || build === BUILD) return;
        const busy = typed.current || document.querySelector('[data-loading="true"], dialog[open], [aria-modal="true"]');
        if (returning && !busy) window.location.reload();
        else setNewer(true);
      } catch {
        // Offline, or the server is just restarting: asked again later.
      }
    };

    const onTyped = () => {
      typed.current = true;
    };
    const onVisible = () => {
      if (document.visibilityState === "visible" && Date.now() - last > 10_000) void check(true);
    };
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") void check(false);
    }, EVERY_MS);
    document.addEventListener("input", onTyped, true);
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", onVisible);
    // A page the browser kept in memory ("Back") may be from before the release.
    const onShow = (event: PageTransitionEvent) => {
      if (event.persisted) void check(true);
    };
    window.addEventListener("pageshow", onShow);
    return () => {
      clearInterval(timer);
      document.removeEventListener("input", onTyped, true);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", onVisible);
      window.removeEventListener("pageshow", onShow);
    };
  }, []);

  if (!newer) return null;
  return (
    <div
      role="status"
      style={{ position: "fixed", insetInline: 0, bottom: 16, zIndex: 2147483000, display: "flex", justifyContent: "center", padding: "0 16px", pointerEvents: "none" }}
    >
      <div style={{ pointerEvents: "auto", display: "flex", flexWrap: "wrap", alignItems: "center", gap: 12, padding: "10px 14px", borderRadius: 10, background: "#252b28", color: "#ffffff", fontSize: 14, boxShadow: "0 8px 30px #00000040" }}>
        <span>{t("update.available")}</span>
        <button type="button" onClick={() => window.location.reload()} style={{ minHeight: 36, padding: "0 14px", border: 0, borderRadius: 7, background: "#ffcb08", color: "#252b28", fontWeight: 700, fontSize: 14, cursor: "pointer" }}>
          {t("update.reload")}
        </button>
      </div>
    </div>
  );
}
