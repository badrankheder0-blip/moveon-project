"use client";

import { useQuery } from "@tanstack/react-query";
import { type CSSProperties } from "react";

import { euroDe, money } from "@/lib/admin/format";
import { defineText, useText } from "@/lib/admin/text";
import { useApi } from "@/lib/api";

import { PRICE_GROUPS, PRICE_TEXT, type PriceItem } from "../preise/price-items";
import css from "./page.module.css";
import { ICONS, Icon, Sum, button, grossFromNet, parseNum, r2, type LineDraft } from "./quote-shared";

const TEXT = defineText({
  other: { de: "Weitere Positionen", en: "Further items", ar: "بنود أخرى", tr: "Diğer kalemler" },
  otherHint: { de: "Rabatte, Pauschalen und alles, was zu keiner Leistung gehört.", en: "Discounts, flat fees and anything that belongs to no service.", ar: "الخصومات والمبالغ المقطوعة وكل ما لا يتبع خدمة معيّنة.", tr: "İndirimler, sabit ücretler ve hiçbir hizmete ait olmayan her şey." },
  noServices: { de: "Wählen Sie unter „Leistungen“ zuerst, was der Kunde bucht. Jede Leistung bekommt hier ihren eigenen Preisblock.", en: "Choose what the customer books under “Services” first. Each service then gets its own price block here.", ar: "اختر أولاً الخدمات التي يطلبها الزبون في قسم «الخدمات»، وسيظهر هنا قسم أسعار مستقل لكل خدمة.", tr: "Önce “Hizmetler” bölümünde müşterinin ne aldığını seçin. Her hizmet burada kendi fiyat bloğunu alır." },
  empty: { de: "Noch kein Preis für diese Leistung.", en: "No price for this service yet.", ar: "لا يوجد سعر لهذه الخدمة بعد.", tr: "Bu hizmet için henüz fiyat yok." },
  lD: { de: "Beschreibung", en: "Description", ar: "الوصف", tr: "Açıklama" },
  lP: { de: "Preis (netto)", en: "Price (net)", ar: "السعر (صافٍ)", tr: "Fiyat (net)" },
  addLine: { de: "Eigene Position", en: "Own line", ar: "بند مخصص", tr: "Özel kalem" },
  fromList: { de: "Aus der Preisliste …", en: "From the price list…", ar: "من قائمة الأسعار…", tr: "Fiyat listesinden…" },
  removeLine: { de: "Position entfernen", en: "Remove line", ar: "حذف البند", tr: "Kalemi kaldır" },
  subtotal: { de: "Zwischensumme", en: "Subtotal", ar: "المجموع الفرعي", tr: "Ara toplam" },
  net: { de: "Netto", en: "Net", ar: "المبلغ الصافي", tr: "Net" },
  vat: { de: "USt. {n} %", en: "VAT {n} %", ar: "ضريبة القيمة المضافة {n}%", tr: "KDV %{n}" },
  gross: { de: "Gesamt", en: "Total", ar: "الإجمالي", tr: "Toplam" },
  general: { de: "Allgemein", en: "General", ar: "عام", tr: "Genel" },
});

const OTHER = "__other__";

export function usePriceItems() {
  const { sdk } = useApi();
  return useQuery({
    queryKey: ["admin", "pricing", "items"],
    queryFn: () => sdk.http.get<{ items: PriceItem[] }>("/api/pricing/items"),
    select: (data) => data.items,
    retry: false,
    staleTime: 60_000,
  });
}

export function QuotePrices({
  lines,
  services,
  serviceName,
  canEdit,
  vat,
  legacyVat,
  netAmount,
  onLines,
  onCommit,
}: {
  lines: LineDraft[];
  services: string[];
  serviceName: (key: string) => string;
  canEdit: boolean;
  vat: number;
  legacyVat?: boolean;
  netAmount?: number;
  onLines: (next: LineDraft[]) => void;
  onCommit: (next: LineDraft[]) => void;
}) {
  const tx = useText(TEXT);
  const px = useText(PRICE_TEXT);
  const items = usePriceItems().data ?? [];

  const groupOf = (line: LineDraft) => (line.service && services.includes(line.service) ? line.service : OTHER);
  const groups = [...services, OTHER];
  const net = netAmount ?? r2(lines.reduce((sum, line) => sum + parseNum(line.price), 0));
  const gross = grossFromNet(net, vat, legacyVat);

  const add = (line: LineDraft) => {
    const next = [...lines, line];
    onLines(next);
    onCommit(next);
  };

  const cell: CSSProperties = { height: 38, padding: "0 10px", border: "1px solid #cfd3cb", borderRadius: 6, background: "#ffffff", fontSize: 13, color: "#252b28", minWidth: 0, fontVariantNumeric: "tabular-nums" };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      {services.length === 0 ? <p style={{ padding: 14, border: "1px dashed #cfd3cb", borderRadius: 8, color: "#686c65", fontSize: 12.5, textAlign: "center" }}>{tx("noServices")}</p> : null}

      {groups.map((group) => {
        const rows = lines.map((line, index) => ({ line, index })).filter(({ line }) => groupOf(line) === group);
        const subtotal = r2(rows.reduce((sum, { line }) => sum + parseNum(line.price), 0));
        const key = group === OTHER ? null : group;
        const offered = items.filter((item) => item.isActive && (item.service === "general" || (key !== null && item.service === key)));
        return (
          <div key={group} className={css.lines} style={{ border: "1px solid #e3e5de", borderRadius: 10, overflow: "hidden" }}>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, padding: "12px 16px", background: "#fafaf7", borderBottom: "1px solid #eef0ea" }}>
              <span style={{ display: "flex", flexDirection: "column", gap: 2, minWidth: 0 }}>
                <b style={{ fontSize: 14, fontWeight: 650 }}>{key ? serviceName(key) : tx("other")}</b>
                {key ? null : <small style={{ fontSize: 11.5, color: "#686c65" }}>{tx("otherHint")}</small>}
              </span>
              <b style={{ fontSize: 14, fontWeight: 650, fontVariantNumeric: "tabular-nums", flex: "none" }}>
                <bdi>{money(subtotal)}</bdi>
              </b>
            </div>
            <div style={{ padding: "12px 16px", display: "flex", flexDirection: "column", gap: 8 }}>
              {rows.length === 0 ? (
                key ? <p style={{ color: "#686c65", fontSize: 12.5 }}>{tx("empty")}</p> : null
              ) : (
                <>
                  <div className={css.lineRow} style={{ fontSize: 11, color: "#686c65" }}>
                    <span>{tx("lD")}</span>
                    <span>{tx("lP")}</span>
                    <span />
                  </div>
                  {rows.map(({ line, index }) => {
                    const set = (field: "description" | "price", value: string) => onLines(lines.map((l, j) => (j === index ? { ...l, [field]: value } : l)));
                    return (
                      <div key={index} className={css.lineRow}>
                        <input dir="auto" value={line.description} readOnly={!canEdit} aria-label={tx("lD")} onChange={(event) => set("description", event.target.value)} onBlur={() => onCommit(lines)} style={cell} />
                        <input dir="auto" inputMode="decimal" aria-label={tx("lP")} value={line.price} readOnly={!canEdit} onChange={(event) => set("price", event.target.value)} onBlur={() => onCommit(lines)} style={cell} />
                        {canEdit ? (
                          <button
                            type="button"
                            className={css.del}
                            aria-label={tx("removeLine")}
                            onClick={() => {
                              const next = lines.filter((_, j) => j !== index);
                              onLines(next);
                              onCommit(next);
                            }}
                            style={{ width: 28, height: 28, display: "grid", placeItems: "center", border: 0, borderRadius: 6, background: "transparent", color: "#686c65", padding: 0 }}
                          >
                            <Icon d={ICONS.close} size={14} width={2.2} />
                          </button>
                        ) : (
                          <span />
                        )}
                      </div>
                    );
                  })}
                </>
              )}
              {canEdit ? (
                <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center", paddingTop: 4 }}>
                  <button type="button" className={css.line} onClick={() => add({ description: "", price: "0", service: key })} style={{ ...button, gap: 6, minHeight: 34, padding: "0 12px" }}>
                    <Icon d={ICONS.plus} size={12} width={2.6} />
                    {tx("addLine")}
                  </button>
                  {offered.length > 0 ? (
                    <select
                      value=""
                      aria-label={tx("fromList")}
                      onChange={(event) => {
                        const item = offered.find((entry) => entry.id === event.target.value);
                        if (item) add({ description: item.name, price: String(r2(Number.parseFloat(item.amount) || 0)), service: key });
                      }}
                      style={{ height: 34, padding: "0 8px", border: "1px solid #cfd3cb", borderRadius: 6, background: "#ffffff", fontSize: 12, fontWeight: 600, color: "#252b28", maxWidth: 320 }}
                    >
                      <option value="">{tx("fromList")}</option>
                      {PRICE_GROUPS.map((priceGroup) => {
                        const inGroup = offered.filter((item) => item.group === priceGroup);
                        if (inGroup.length === 0) return null;
                        return (
                          <optgroup key={priceGroup} label={px(`pg_${priceGroup}`)}>
                            {inGroup.map((item) => (
                              <option key={item.id} value={item.id}>
                                {item.name} · {euroDe(Number.parseFloat(item.amount) || 0)} {px(`pu_${item.unit}`)}
                                {item.service === "general" && key ? ` · ${tx("general")}` : ""}
                              </option>
                            ))}
                          </optgroup>
                        );
                      })}
                    </select>
                  ) : null}
                </div>
              ) : null}
            </div>
          </div>
        );
      })}

      <div style={{ display: "flex", flexDirection: "column", gap: 6, padding: "12px 16px", border: "1px solid #e3e5de", borderRadius: 10, background: "#fcfcfa", fontSize: 13 }}>
        <Sum label={tx("net")} value={money(net)} />
        <Sum label={tx("vat", { n: String(vat) })} value={money(gross - net)} />
        <Sum label={tx("gross")} value={money(gross)} strong />
      </div>
    </div>
  );
}
