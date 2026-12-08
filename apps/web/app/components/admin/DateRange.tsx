"use client";

import { useState } from "react";

import { dayKey } from "@/lib/admin/format";
import { defineText, useText } from "@/lib/admin/text";

/**
 * The dashboard's date-range picker: a few ready ranges, and two day fields
 * that show once the custom range is chosen.
 *
 * Days are calendar days ("YYYY-MM-DD") in the viewer's own calendar, both
 * ends included. An empty end is an open end. The Orders list and the audit
 * log both filter with it, so a range reads the same on every screen.
 */

const TEXT = defineText({
  from: { de: "Von", en: "From", ar: "من", tr: "Başlangıç" },
  to: { de: "Bis", en: "To", ar: "إلى", tr: "Bitiş" },
  range: { de: "Zeitraum", en: "Period", ar: "الفترة", tr: "Dönem" },
  any: { de: "Jederzeit", en: "Any time", ar: "كل الأوقات", tr: "Her zaman" },
  today: { de: "Heute", en: "Today", ar: "اليوم", tr: "Bugün" },
  last7: { de: "Letzte 7 Tage", en: "Last 7 days", ar: "آخر 7 أيام", tr: "Son 7 gün" },
  last30: { de: "Letzte 30 Tage", en: "Last 30 days", ar: "آخر 30 يوماً", tr: "Son 30 gün" },
  thisMonth: { de: "Dieser Monat", en: "This month", ar: "هذا الشهر", tr: "Bu ay" },
  lastMonth: { de: "Letzter Monat", en: "Last month", ar: "الشهر الماضي", tr: "Geçen ay" },
  next7: { de: "Nächste 7 Tage", en: "Next 7 days", ar: "الأيام السبعة القادمة", tr: "Önümüzdeki 7 gün" },
  next30: { de: "Nächste 30 Tage", en: "Next 30 days", ar: "الثلاثون يوماً القادمة", tr: "Önümüzdeki 30 gün" },
  custom: { de: "Eigener Zeitraum", en: "Custom", ar: "فترة مخصصة", tr: "Özel" },
});

export interface DayRange {
  from: string;
  to: string;
}

export function inDayRange(value: string | null | undefined, range: DayRange): boolean {
  if (!range.from && !range.to) return true;
  if (!value) return false;
  const day = /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : dayKey(new Date(value));
  if (range.from && day < range.from) return false;
  if (range.to && day > range.to) return false;
  return true;
}

type Preset = "any" | "today" | "last7" | "last30" | "thisMonth" | "lastMonth" | "next7" | "next30";

function presetRange(preset: Preset, now = new Date()): DayRange {
  const day = (offset: number) => dayKey(new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset));
  switch (preset) {
    case "any":
      return { from: "", to: "" };
    case "today":
      return { from: day(0), to: day(0) };
    case "last7":
      return { from: day(-6), to: day(0) };
    case "last30":
      return { from: day(-29), to: day(0) };
    case "thisMonth":
      return { from: dayKey(new Date(now.getFullYear(), now.getMonth(), 1)), to: dayKey(new Date(now.getFullYear(), now.getMonth() + 1, 0)) };
    case "lastMonth":
      return { from: dayKey(new Date(now.getFullYear(), now.getMonth() - 1, 1)), to: dayKey(new Date(now.getFullYear(), now.getMonth(), 0)) };
    case "next7":
      return { from: day(0), to: day(6) };
    case "next30":
      return { from: day(0), to: day(29) };
  }
}

/** Which ready range the current one is, if any. */
function presetOf(range: DayRange, presets: readonly Preset[]): Preset | "custom" {
  return presets.find((preset) => {
    const candidate = presetRange(preset);
    return candidate.from === range.from && candidate.to === range.to;
  }) ?? "custom";
}

const FIELD = {
  height: 38,
  padding: "0 10px",
  border: "1px solid #cfd3cb",
  borderRadius: 6,
  background: "#ffffff",
  fontSize: 12.5,
  color: "#252b28",
} as const;

export function DateRangePicker({
  value,
  onChange,
  future = false,
}: {
  value: DayRange;
  onChange: (range: DayRange) => void;
  /** Offer the coming days too (for dates that lie ahead, like execution dates). */
  future?: boolean;
}) {
  const tx = useText(TEXT);
  const presets: Preset[] = future
    ? ["any", "today", "last7", "last30", "thisMonth", "lastMonth", "next7", "next30"]
    : ["any", "today", "last7", "last30", "thisMonth", "lastMonth"];
  const matched = presetOf(value, presets);
  const empty = !value.from && !value.to;
  const [custom, setCustom] = useState(matched === "custom");
  if (custom && empty) setCustom(false);
  const current = custom || matched === "custom" ? "custom" : matched;

  return (
    <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
      <select
        aria-label={tx("range")}
        value={current}
        onChange={(event) => {
          const next = event.target.value as Preset | "custom";
          if (next === "custom") {
            setCustom(true);
            if (empty) onChange(presetRange("today"));
            return;
          }
          setCustom(false);
          onChange(presetRange(next));
        }}
        style={{ ...FIELD, paddingInlineEnd: 28 }}
      >
        {presets.map((preset) => (
          <option key={preset} value={preset}>
            {tx(preset)}
          </option>
        ))}
        <option value="custom">{tx("custom")}</option>
      </select>
      {current === "custom" ? (
        <>
          <label style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 12, fontWeight: 600, color: "#4a514d" }}>
            {tx("from")}
            <input
              type="date"
              value={value.from}
              max={value.to || undefined}
              onChange={(event) => onChange({ from: event.target.value, to: value.to })}
              style={FIELD}
            />
          </label>
          <label style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 12, fontWeight: 600, color: "#4a514d" }}>
            {tx("to")}
            <input
              type="date"
              value={value.to}
              min={value.from || undefined}
              onChange={(event) => onChange({ from: value.from, to: event.target.value })}
              style={FIELD}
            />
          </label>
        </>
      ) : null}
    </div>
  );
}
