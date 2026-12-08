"use client";

import { useQuery } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";

import { useApi } from "@/lib/api";

import { input } from "../angebote/quote-shared";
import type { Tx } from "./case-text";
import type { OrderHit, Source } from "./case-types";

export function SourceTag({ source, tx, big }: { source: Source; tx: Tx; big?: boolean }) {
  if (source === "crew")
    return <span style={{ padding: big ? "3px 9px" : "1px 6px", borderRadius: 999, background: "#fff6f6", color: "#b7122b", fontSize: big ? 11 : 10, fontWeight: 650, whiteSpace: "nowrap" }}>{tx("fromCrew")}</span>;
  if (source === "customer")
    return <span style={{ padding: big ? "3px 9px" : "1px 6px", borderRadius: 999, background: "#eef2fb", color: "#3d5a99", fontSize: big ? 11 : 10, fontWeight: 650, whiteSpace: "nowrap" }}>{tx("fromCust")}</span>;
  return null;
}

export function OrderPicker({ tx, value, onPick, disabled }: { tx: Tx; value: OrderHit | null; onPick: (order: OrderHit | null) => void; disabled?: boolean }) {
  const { sdk } = useApi();
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(false);
  const [term, setTerm] = useState("");
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const t = setTimeout(() => setTerm(q.trim()), 250);
    return () => clearTimeout(t);
  }, [q]);

  useEffect(() => {
    if (!open) return;
    const onDown = (event: MouseEvent) => {
      if (!box.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [open]);

  const hits = useQuery({
    queryKey: ["admin", "claims", "orders", term],
    queryFn: () => sdk.http.get<{ orders: OrderHit[] }>("/api/claims/orders", term ? { q: term } : undefined),
    enabled: open,
  });

  if (value) {
    return (
      <div style={{ display: "flex", alignItems: "center", gap: 8, minHeight: 38, paddingInlineStart: 12, paddingInlineEnd: 6, border: "1px solid #cfd3cb", borderRadius: 6, fontSize: 13, color: "#252b28" }}>
        <span style={{ flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
          <bdi>{value.reference}</bdi> · {value.contactName}
        </span>
        {!disabled ? (
          <button type="button" aria-label={tx("remove")} onClick={() => onPick(null)} style={{ width: 28, height: 28, border: 0, borderRadius: 6, background: "transparent", color: "#92958e", fontSize: 16, lineHeight: 1 }}>
            ×
          </button>
        ) : null}
      </div>
    );
  }

  return (
    <div ref={box} style={{ position: "relative" }}>
      <input
        value={q}
        disabled={disabled}
        placeholder={tx("orderSearch")}
        onChange={(event) => {
          setQ(event.target.value);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        style={{ ...input, width: "100%" }}
      />
      {open ? (
        <div style={{ position: "absolute", insetInline: 0, top: "calc(100% + 4px)", zIndex: 20, maxHeight: 240, overflowY: "auto", background: "#ffffff", border: "1px solid #e3e5de", borderRadius: 8, boxShadow: "0 18px 40px #1d22201f" }}>
          {(hits.data?.orders ?? []).map((o) => (
            <button
              key={o.id}
              type="button"
              onClick={() => {
                onPick(o);
                setOpen(false);
                setQ("");
              }}
              style={{ display: "block", width: "100%", padding: "9px 12px", border: 0, borderBottom: "1px solid #eef0ea", background: "#ffffff", textAlign: "start", fontSize: 12.5, color: "#252b28" }}
            >
              <b style={{ fontWeight: 600 }}>
                <bdi>{o.reference}</bdi>
              </b>{" "}
              · {o.contactName}
            </button>
          ))}
          {hits.data && hits.data.orders.length === 0 ? <p style={{ padding: 14, fontSize: 12.5, color: "#92958e", textAlign: "center" }}>{tx("noOrders")}</p> : null}
        </div>
      ) : null}
    </div>
  );
}
