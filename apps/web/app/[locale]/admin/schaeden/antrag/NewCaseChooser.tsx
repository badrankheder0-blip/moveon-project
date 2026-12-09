"use client";

import { useEffect } from "react";

import { useText } from "@/lib/admin/text";

import { TEXT } from "./antrag-text";

const OPTIONS = [
  { key: "damage", title: "chooseDamage", sub: "chooseDamageSub", icon: "M12 9v4M12 17h.01M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z" },
  { key: "application", title: "chooseApplication", sub: "chooseApplicationSub", icon: "M12 2l8 4v6c0 5-3.5 8.5-8 10-4.5-1.5-8-5-8-10V6zM9 12l2 2 4-4" },
] as const;

export function NewCaseChooser({ onPick, onCancel }: { onPick: (kind: "damage" | "application") => void; onCancel: () => void }) {
  const tx = useText(TEXT);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onCancel();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onCancel]);

  return (
    <div role="presentation" onMouseDown={(event) => event.target === event.currentTarget && onCancel()} style={{ position: "fixed", inset: 0, zIndex: 150, display: "grid", placeItems: "center", padding: 20, background: "#0f121180" }}>
      <div role="dialog" aria-modal="true" aria-label={tx("chooserTitle")} style={{ width: "min(640px, 100%)", display: "flex", flexDirection: "column", gap: 16, padding: 24, borderRadius: 16, background: "#ffffff", boxShadow: "0 30px 80px #0000004d" }}>
        <b style={{ fontSize: 19, fontWeight: 650 }}>{tx("chooserTitle")}</b>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 240px), 1fr))", gap: 12 }}>
          {OPTIONS.map((option) => (
            <button
              key={option.key}
              type="button"
              onClick={() => onPick(option.key)}
              style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 10, padding: 18, border: "1px solid #e3e5de", borderRadius: 12, background: "#fafbf8", textAlign: "start", color: "#1d2220" }}
            >
              <span style={{ width: 40, height: 40, display: "grid", placeItems: "center", borderRadius: 10, background: option.key === "application" ? "#fff1f3" : "#fbf4e4", color: option.key === "application" ? "#d71635" : "#7a5a00" }}>
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d={option.icon} />
                </svg>
              </span>
              <b style={{ fontSize: 15, fontWeight: 650 }}>{tx(option.title)}</b>
              <span style={{ fontSize: 12.5, color: "#4a514d", lineHeight: 1.5 }}>{tx(option.sub)}</span>
            </button>
          ))}
        </div>
        <button type="button" onClick={onCancel} style={{ alignSelf: "flex-end", minHeight: 38, padding: "0 14px", border: "1px solid #cfd3cb", borderRadius: 8, background: "#ffffff", fontSize: 12.5, fontWeight: 600 }}>
          {tx("cancel")}
        </button>
      </div>
    </div>
  );
}
