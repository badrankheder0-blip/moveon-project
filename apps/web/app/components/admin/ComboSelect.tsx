"use client";

import { useEffect, useId, useMemo, useRef, useState, type CSSProperties } from "react";

import { defineText, useText } from "@/lib/admin/text";

/**
 * A field with an arrow that opens every choice, a small search at the top of
 * the list for long ones, and — when `allowNew` — the typed text as a new
 * choice. Keyboard: ↓/↑ to move, Enter to pick, Escape to close.
 */
const TEXT = defineText({
  search: { de: "Suchen…", en: "Search…", ar: "بحث…", tr: "Ara…" },
  none: { de: "Keine Treffer", en: "No matches", ar: "لا نتائج", tr: "Sonuç yok" },
  create: { de: "Neu: „{v}“", en: "New: “{v}”", ar: "جديد: «{v}»", tr: "Yeni: “{v}”" },
  open: { de: "Auswahl öffnen", en: "Open choices", ar: "فتح الخيارات", tr: "Seçenekleri aç" },
});

export function ComboSelect({
  value,
  options,
  onChange,
  placeholder,
  allowNew = true,
  ariaLabel,
  style,
  compact = false,
}: {
  value: string;
  options: string[];
  onChange: (value: string) => void;
  placeholder?: string;
  /** Offer the searched text as a new choice when nothing matches it exactly. */
  allowNew?: boolean;
  ariaLabel?: string;
  style?: CSSProperties;
  /** The table's borderless look, framed on hover and focus. */
  compact?: boolean;
}) {
  const tx = useText(TEXT);
  const listId = useId();
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [active, setActive] = useState(0);
  const host = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);

  const needle = search.trim().toLowerCase();
  const shown = useMemo(() => options.filter((option) => !needle || option.toLowerCase().includes(needle)), [options, needle]);
  const canCreate = allowNew && search.trim() !== "" && !options.some((option) => option.toLowerCase() === needle);
  const choices = canCreate ? [...shown, search.trim()] : shown;

  useEffect(() => {
    if (!open) return;
    setActive(Math.max(choices.findIndex((option) => option === value), 0));
    const close = (event: MouseEvent) => {
      if (host.current && !host.current.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    requestAnimationFrame(() => searchRef.current?.focus());
    return () => document.removeEventListener("mousedown", close);
    // Only when it opens: typing moves the highlight itself.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const pick = (next: string) => {
    setOpen(false);
    setSearch("");
    if (next && next !== value) onChange(next);
  };

  const frame: CSSProperties = compact
    ? { height: 32, padding: "0 6px 0 8px", border: "1px solid transparent", borderRadius: 5, background: "transparent", fontSize: 13 }
    : { height: 41, padding: "0 10px 0 12px", border: "1px solid #cfd3cb", borderRadius: 6, background: "#ffffff", fontSize: 13 };

  return (
    <div ref={host} style={{ position: "relative", minWidth: 0, ...style }}>
      <button
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={listId}
        aria-label={ariaLabel ? `${ariaLabel}: ${value || "—"}` : tx("open")}
        onClick={() => setOpen((now) => !now)}
        onKeyDown={(event) => {
          if (event.key === "ArrowDown" || event.key === "Enter" || event.key === " ") {
            event.preventDefault();
            setOpen(true);
          }
        }}
        className="a-combo-trigger"
        style={{
          ...frame,
          width: "100%",
          display: "flex",
          alignItems: "center",
          gap: 6,
          color: value ? "#252b28" : "#686c65",
          textAlign: "start",
          cursor: "pointer",
          ...(open ? { borderColor: "#d71635", background: "#ffffff" } : {}),
        }}
      >
        <span style={{ flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{value || placeholder || "—"}</span>
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#4a514d" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ flex: "none", transform: open ? "rotate(180deg)" : undefined, transition: "transform .15s" }}>
          <path d="m6 9 6 6 6-6" />
        </svg>
      </button>

      {open ? (
        <div
          style={{ position: "absolute", insetInlineStart: 0, top: "calc(100% + 4px)", zIndex: 40, width: "max(100%, 240px)", display: "flex", flexDirection: "column", border: "1px solid #e3e5de", borderRadius: 8, background: "#ffffff", boxShadow: "0 16px 40px #1d222024" }}
        >
          <div style={{ padding: 8, borderBottom: "1px solid #eef0ea" }}>
            <input
              ref={searchRef}
              value={search}
              placeholder={tx("search")}
              aria-label={tx("search")}
              aria-controls={listId}
              onChange={(event) => {
                setSearch(event.target.value);
                setActive(0);
              }}
              onKeyDown={(event) => {
                if (event.key === "ArrowDown") {
                  event.preventDefault();
                  setActive((at) => Math.min(at + 1, choices.length - 1));
                } else if (event.key === "ArrowUp") {
                  event.preventDefault();
                  setActive((at) => Math.max(at - 1, 0));
                } else if (event.key === "Enter") {
                  event.preventDefault();
                  const choice = choices[active];
                  if (choice) pick(choice);
                } else if (event.key === "Escape") {
                  setOpen(false);
                  setSearch("");
                }
              }}
              style={{ width: "100%", height: 34, padding: "0 10px", border: "1px solid #cfd3cb", borderRadius: 6, fontSize: 13, color: "#252b28" }}
            />
          </div>
          <ul id={listId} role="listbox" style={{ maxHeight: 260, overflowY: "auto", margin: 0, padding: 4, listStyle: "none" }}>
            {choices.map((option, index) => {
              const isNew = canCreate && index === choices.length - 1;
              const selected = option === value;
              return (
                <li
                  key={`${isNew ? "new:" : ""}${option}`}
                  role="option"
                  aria-selected={selected}
                  onMouseEnter={() => setActive(index)}
                  onMouseDown={(event) => {
                    event.preventDefault();
                    pick(option);
                  }}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: 8,
                    padding: "8px 10px",
                    borderRadius: 5,
                    fontSize: 13,
                    cursor: "pointer",
                    background: index === active ? "#f5f5f0" : "transparent",
                    color: isNew ? "#b7122b" : "#252b28",
                    fontWeight: selected || isNew ? 600 : 400,
                  }}
                >
                  <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{isNew ? tx("create", { v: option }) : option}</span>
                  {selected ? (
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#d71635" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <path d="M20 6 9 17l-5-5" />
                    </svg>
                  ) : null}
                </li>
              );
            })}
            {choices.length === 0 ? <li style={{ padding: "10px", fontSize: 12.5, color: "#686c65" }}>{tx("none")}</li> : null}
          </ul>
        </div>
      ) : null}
    </div>
  );
}
