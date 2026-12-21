"use client";

import { holidayLabel } from "./holiday-label";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";

import { useToast } from "@/app/components/admin/AdminShell";
import { defineText, useText } from "@/lib/admin/text";
import { useApi } from "@/lib/api";
import { useI18n } from "@/lib/i18n/provider";

const TEXT = defineText({
  holiday: {
    de: "Gesetzlicher Feiertag · automatisch geschlossen",
    en: "Public holiday · closed automatically",
    ar: "عطلة رسمية · مغلق تلقائياً",
    tr: "Resmi tatil · otomatik olarak kapalı",
  },
  closed: { de: "Sonntag · immer geschlossen", en: "Sunday · always closed", ar: "الأحد · مغلق دائماً", tr: "Pazar · her zaman kapalı" },
  open: { de: "Offen für Buchungen", en: "Open for bookings", ar: "مفتوح للحجز", tr: "Rezervasyona açık" },
  shut: { de: "Für Buchungen geschlossen", en: "Closed for bookings", ar: "مغلق أمام الحجوزات", tr: "Rezervasyona kapalı" },
  change: { de: "Ändern", en: "Change", ar: "تغيير", tr: "Değiştir" },
  block: { de: "Diesen Tag schließen", en: "Close this day", ar: "إغلاق هذا اليوم أمام الحجوزات", tr: "Bu günü kapat" },
  blockSub: {
    de: "Kunden können an diesem Tag nicht buchen. Bereits gebuchte Aufträge bleiben bestehen.",
    en: "Customers can't book this day. Orders already booked for it stay as they are.",
    ar: "لن يتمكن الزبائن من الحجز في هذا اليوم. الطلبات المحجوزة مسبقاً تبقى كما هي.",
    tr: "Müşteriler bu güne rezervasyon yapamaz. Önceden alınmış siparişler olduğu gibi kalır.",
  },
  reason: { de: "Grund (nur intern sichtbar)", en: "Reason (only the team sees it)", ar: "سبب الإغلاق (يظهر لفريق العمل فقط)", tr: "Sebep (yalnızca ekip görür)" },
  reasonPh: { de: "z. B. Betriebsurlaub", en: "e.g. company holiday", ar: "مثلاً: عطلة الشركة", tr: "örn. şirket tatili" },
  cancel: { de: "Abbrechen", en: "Cancel", ar: "إلغاء", tr: "İptal" },
  save: { de: "Speichern", en: "Save", ar: "حفظ", tr: "Kaydet" },
  saved: { de: "Der Tag wurde gespeichert.", en: "The day was saved.", ar: "تم حفظ التغيير.", tr: "Gün kaydedildi." },
  saveFailed: { de: "Speichern fehlgeschlagen. Bitte erneut versuchen.", en: "Saving failed. Please try again.", ar: "تعذّر الحفظ. يرجى المحاولة مرة أخرى.", tr: "Kaydedilemedi. Lütfen tekrar deneyin." },
  loadFailed: { de: "Der Tag konnte nicht geladen werden.", en: "The day could not be loaded.", ar: "تعذّر تحميل بيانات هذا اليوم.", tr: "Gün yüklenemedi." },
});

export interface AdminDay {
  date: string;
  blocked: { reason: string } | null;
  holiday: string | null;
  closed: boolean;
}

export interface AdminRange {
  closedWeekday: number;
  days: AdminDay[];
}

export const availabilityKey = ["admin", "availability"] as const;

const btn = { minHeight: 34, padding: "0 13px", border: "1px solid #e3e5de", borderRadius: 7, background: "#ffffff", color: "#252b28", fontSize: 12, fontWeight: 600 } as const;

export function DayAvailability({ date, canEdit }: { date: string; canEdit: boolean }) {
  const { sdk } = useApi();
  const { locale } = useI18n();
  const tx = useText(TEXT);
  const toast = useToast();
  const queryClient = useQueryClient();

  const info = useQuery({
    queryKey: [...availabilityKey, "day", date],
    queryFn: () => sdk.http.get<AdminRange>("/api/availability/admin", { from: date, to: date }),
  });
  const day = info.data?.days[0];

  const [editing, setEditing] = useState(false);
  const [blocked, setBlocked] = useState(false);
  const [reason, setReason] = useState("");

  useEffect(() => {
    if (!day || editing) return;
    setBlocked(Boolean(day.blocked));
    setReason(day.blocked?.reason === "Gesperrt" ? "" : (day.blocked?.reason ?? ""));
  }, [day, editing]);

  const save = useMutation({
    mutationFn: () => sdk.http.patch<AdminDay>(`/api/availability/days/${date}`, { blocked, ...(blocked && reason.trim() ? { reason: reason.trim() } : {}) }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: availabilityKey });
      toast(tx("saved"));
      setEditing(false);
    },
    onError: () => toast(tx("saveFailed")),
  });

  if (info.isError) return <div role="alert" className="a-note is-error">{tx("loadFailed")}</div>;
  if (!day) return <div className="a-skel" style={{ height: 40 }} />;
  if (day.holiday) {
    return (
      <div className="a-note is-warn">
        <span>
          <b>{holidayLabel(day.holiday, locale)}</b> · {tx("holiday")}
        </span>
      </div>
    );
  }
  if (day.closed) return <div className="a-note is-warn">{tx("closed")}</div>;

  const shutReason = day.blocked && day.blocked.reason !== "Gesperrt" ? day.blocked.reason : "";

  if (!editing) {
    return (
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, padding: "10px 14px", border: "1px solid #e3e5de", borderRadius: 10, background: day.blocked ? "#fff6f6" : "#f6faf6" }}>
        <span style={{ display: "flex", alignItems: "center", gap: 8, minWidth: 0 }}>
          <i style={{ width: 8, height: 8, borderRadius: "50%", background: day.blocked ? "#d71635" : "#3f9a5a", flex: "none" }} />
          <span style={{ fontSize: 12.5, fontWeight: 600, color: day.blocked ? "#b7122b" : "#2f6b47" }}>
            {day.blocked ? tx("shut") : tx("open")}
            {shutReason ? <span style={{ fontWeight: 500, color: "#4a514d" }}> · {shutReason}</span> : null}
          </span>
        </span>
        {canEdit ? (
          <button type="button" onClick={() => setEditing(true)} style={btn}>
            {tx("change")}
          </button>
        ) : null}
      </div>
    );
  }

  return (
    <fieldset disabled={save.isPending} style={{ border: "1px solid #e3e5de", borderRadius: 10, margin: 0, padding: 12, display: "flex", flexDirection: "column", gap: 12, minWidth: 0 }}>
      <button
        type="button"
        role="checkbox"
        aria-checked={blocked}
        onClick={() => setBlocked((value) => !value)}
        style={{ display: "flex", alignItems: "flex-start", gap: 10, padding: "10px 12px", border: `1.5px solid ${blocked ? "#d71635" : "#e3e5de"}`, borderRadius: 10, background: blocked ? "#fff6f6" : "#ffffff", textAlign: "start", color: "#252b28" }}
      >
        <span style={{ width: 16, height: 16, marginTop: 2, borderRadius: 4, border: `1.5px solid ${blocked ? "#d71635" : "#cfd3cb"}`, background: blocked ? "#d71635" : "#ffffff", display: "grid", placeItems: "center", flex: "none", color: "#ffffff" }}>
          <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M5 12l5 5L20 7" />
          </svg>
        </span>
        <span style={{ display: "flex", flexDirection: "column", gap: 2 }}>
          <b style={{ fontSize: 13, fontWeight: 650 }}>{tx("block")}</b>
          <small style={{ fontSize: 11.5, color: "#686c65", lineHeight: 1.4 }}>{tx("blockSub")}</small>
        </span>
      </button>
      {blocked ? (
        <label style={{ display: "flex", flexDirection: "column", gap: 6, fontSize: 11.5, fontWeight: 600, color: "#4a514d" }}>
          {tx("reason")}
          <input
            dir="auto"
            value={reason}
            maxLength={200}
            placeholder={tx("reasonPh")}
            onChange={(event) => setReason(event.target.value)}
            style={{ height: 38, padding: "0 12px", border: "1px solid #cfd3cb", borderRadius: 8, background: "#ffffff", fontSize: 13, color: "#252b28" }}
          />
        </label>
      ) : null}
      <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
        <button type="button" onClick={() => setEditing(false)} style={btn}>
          {tx("cancel")}
        </button>
        <button type="button" onClick={() => save.mutate()} style={{ ...btn, border: "1px solid #d71635", background: "#d71635", color: "#ffffff", opacity: save.isPending ? 0.6 : 1 }}>
          {tx("save")}
        </button>
      </div>
    </fieldset>
  );
}
