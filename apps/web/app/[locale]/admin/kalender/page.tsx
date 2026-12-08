"use client";

import { holidayLabel } from "./holiday-label";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";

import { AdminShell } from "@/app/components/admin/AdminShell";
import styles from "@/app/components/admin/orders/orders.module.css";
import { SERVICE_TEXT, STATUS_DOT, dateTag, dayKey, type OrderStatus } from "@/lib/admin/format";
import { ADMIN_PATHS } from "@/lib/admin/nav";
import { defineText, useText } from "@/lib/admin/text";
import { useApi } from "@/lib/api";
import { LOCALE_META } from "@/lib/i18n/config";
import { useRealtimeEvent } from "@/lib/useRealtime";
import { useI18n } from "@/lib/i18n/provider";

import { availabilityKey, type AdminDay, type AdminRange } from "./DayAvailability";
import { DayPanel } from "./DayPanel";

/**
 * Calendar: every scheduled job by date, as the admin prototype draws it —
 * a Monday-first month grid on wide screens, an agenda on phones. Each day of
 * an order is its own job (a long move fills two); cancelled orders are left
 * out. Clicking a job opens the order (its team and service area are in the
 * chip's tooltip), and the jobs can be narrowed to one service area.
 *
 * There is no daily limit — m.on works with many partner companies, so an
 * open day takes every booking. A day shows why it is shut, when it is: a day
 * the office closed (with its reason), a public holiday or Sunday — the last
 * two automatically.
 */

const TEXT = defineText({
  title: { de: "Kalender", en: "Calendar", ar: "التقويم", tr: "Takvim" },
  sub: {
    de: "Alle geplanten Einsätze und Besichtigungen nach Datum. Klicken Sie auf einen Tag, um die gebuchten Kunden zu sehen, Notizen und Dateien anzulegen oder den Tag zu schließen.",
    en: "Every scheduled job and site visit by date. Click a day to see its booked customers, add notes and files, or close the day.",
    ar: "كل المهام وزيارات المعاينة حسب التاريخ. اضغط على أي يوم لترى الزبائن المحجوزين فيه، وتضيف ملاحظة أو ملفاً لكل زبون، أو تغلق اليوم.",
    tr: "Planlanan tüm işler ve keşif ziyaretleri tarihe göre. Rezervasyonlu müşterileri görmek, not ve dosya eklemek ya da günü kapatmak için bir güne tıklayın.",
  },
  today: { de: "Heute", en: "Today", ar: "اليوم", tr: "Bugün" },
  prevMonth: { de: "Vorheriger Monat", en: "Previous month", ar: "الشهر السابق", tr: "Önceki ay" },
  nextMonth: { de: "Nächster Monat", en: "Next month", ar: "الشهر التالي", tr: "Sonraki ay" },
  more: { de: "+{n} weitere", en: "+{n} more", ar: "+{n} أخرى", tr: "+{n} daha" },
  noJobs: { de: "Keine Einsätze in diesem Monat.", en: "No jobs this month.", ar: "لا توجد مهام في هذا الشهر.", tr: "Bu ay iş yok." },
  noTeam: { de: "Kein Team", en: "No team", ar: "بدون فريق", tr: "Ekip yok" },
  noArea: { de: "Außerhalb der Servicegebiete", en: "Outside the service zones", ar: "خارج مناطق الخدمة", tr: "Hizmet bölgeleri dışında" },
  secondDay: { de: "Tag 2", en: "Day 2", ar: "اليوم الثاني", tr: "2. gün" },
  loadFailed: { de: "Der Kalender konnte nicht geladen werden.", en: "The calendar could not be loaded.", ar: "تعذّر تحميل التقويم.", tr: "Takvim yüklenemedi." },
  blocked: { de: "Geschlossen", en: "Closed", ar: "مغلق", tr: "Kapalı" },
  sunday: { de: "Sonntag", en: "Sunday", ar: "عطلة الأحد", tr: "Pazar" },
  openDay: { de: "Tag öffnen: {d}", en: "Open day: {d}", ar: "عرض يوم {d}", tr: "Günü aç: {d}" },
  pickDay: { de: "Tag wählen", en: "Pick a day", ar: "اختر يوماً", tr: "Gün seç" },
  area: { de: "Servicegebiet", en: "Service area", ar: "منطقة الخدمة", tr: "Hizmet bölgesi" },
  teamResponse: { de: "Teamantwort", en: "Team response", ar: "رد الفريق", tr: "Ekip yanıtı" },
  allResponses: { de: "Alle Antworten", en: "All responses", ar: "كل الردود", tr: "Tüm yanıtlar" },
  pending: { de: "Wartet", en: "Pending", ar: "بانتظار الرد", tr: "Bekliyor" },
  accepted: { de: "Angenommen", en: "Accepted", ar: "مقبول", tr: "Kabul edildi" },
  rejected: { de: "Abgelehnt", en: "Rejected", ar: "مرفوض", tr: "Reddedildi" },
  allAreas: { de: "Alle Gebiete", en: "All areas", ar: "كل المناطق", tr: "Tüm bölgeler" },
  visit: { de: "Besichtigung", en: "Visit", ar: "معاينة", tr: "Keşif" },
  dayCount: { de: "{n} Kunden", en: "{n} customers", ar: "{n} زبائن", tr: "{n} müşteri" },
});

/** A shut day's background: light diagonal stripes, so it reads as closed at a glance. */
const SHUT_BG = "repeating-linear-gradient(135deg,#f6f6f2 0 6px,#efefe9 6px 12px)";

/** The "Outside the service zones" choice of the area filter. */
const NO_AREA = "__none";

interface Job {
  id: string;
  reference: string;
  status: OrderStatus;
  serviceType: string;
  contactName: string;
  scheduledDate: string | null;
  scheduledTime: string | null;
  scheduledSecondDate: string | null;
  teamId: string | null;
  teamName: string | null;
  teamArea: string | null;
  offerStatus: "pending" | "accepted" | "rejected" | null;
  /** The service area the pickup address lies in. */
  areaId: string | null;
  areaName: string | null;
}

interface Visit {
  id: string;
  number: string;
  customerName: string;
  company: string | null;
  visitDate: string;
  visitTime: string | null;
  visitBy: string | null;
}

interface Area {
  id: string;
  name: string;
  colour: string;
}

/** The job chip colours: the status pill's background and text. */
const CHIP: Record<OrderStatus, { bg: string; fg: string }> = {
  quoted: { bg: "#fbf4e4", fg: "#5c4a00" },
  confirmed: { bg: "#edf5ed", fg: "#3f705a" },
  completed: { bg: "#f5f5f0", fg: "#252b28" },
  cancelled: { bg: "#fff6f6", fg: "#b7122b" },
};

export default function CalendarPage() {
  const { sdk, can } = useApi();
  const { locale } = useI18n();
  const tx = useText(TEXT);
  const canEdit = can("availability.write");
  /** The day whose window is open. */
  const [openDay, setOpenDay] = useState<string | null>(null);
  /** The service area the jobs are narrowed to, or "" for all. */
  const [area, setArea] = useState("");
  const [response, setResponse] = useState("");
  const sx = useText(SERVICE_TEXT);
  const router = useRouter();
  const rtl = LOCALE_META[locale].dir === "rtl";
  const loc = dateTag(locale);

  const now = new Date();
  const [cal, setCal] = useState({ y: now.getFullYear(), m: now.getMonth() });

  const grid = useMemo(() => {
    const first = new Date(cal.y, cal.m, 1);
    const offset = (first.getDay() + 6) % 7;
    const start = new Date(cal.y, cal.m, 1 - offset);
    const days = Array.from({ length: 42 }, (_, i) => new Date(start.getFullYear(), start.getMonth(), start.getDate() + i));
    // Five rows when the sixth would be all next month.
    return days.slice(35).every((d) => d.getMonth() !== cal.m) ? days.slice(0, 35) : days;
  }, [cal]);

  const from = dayKey(grid[0]!);
  const to = dayKey(grid[grid.length - 1]!);
  const cache = useQueryClient();
  useRealtimeEvent("order.team_offer_decided", () => { void cache.invalidateQueries({ queryKey: ["admin", "orders", "calendar"] }); });
  useRealtimeEvent("zone.changed", () => { void cache.invalidateQueries({ queryKey: ["admin", "orders", "calendar"] }); });
  const jobs = useQuery({
    queryKey: ["admin", "orders", "calendar", from, to],
    queryFn: () => sdk.http.get<{ jobs: Job[]; areas?: Area[]; visits?: Visit[] }>("/api/orders/calendar", { from, to }),
    refetchInterval: 60_000,
  });

  const availability = useQuery({
    queryKey: [...availabilityKey, from, to],
    queryFn: () => sdk.http.get<AdminRange>("/api/availability/admin", { from, to }),
    refetchInterval: 60_000,
  });
  const dayInfo = useMemo(() => new Map<string, AdminDay>((availability.data?.days ?? []).map((d) => [d.date, d])), [availability.data]);

  /** Why a day is shut, in a few words, or null when it is open. */
  const shutLabel = (info: AdminDay | undefined): string | null =>
    !info ? null : info.holiday ? holidayLabel(info.holiday, locale) : info.closed ? tx("sunday") : info.blocked ? (info.blocked.reason === "Gesperrt" ? tx("blocked") : `${tx("blocked")} · ${info.blocked.reason}`) : null;

  const serviceName = (key: string) => (key in SERVICE_TEXT ? sx(key as keyof typeof SERVICE_TEXT) : key);
  const areas = jobs.data?.areas ?? [];
  const byDate = useMemo(() => {
    const out: Record<string, { job: Job; time: string; second: boolean }[]> = {};
    for (const job of jobs.data?.jobs ?? []) {
      if (job.status === "cancelled" || (response && job.offerStatus !== response)) continue;
      if (area === NO_AREA ? job.areaId !== null : area !== "" && job.areaId !== area) continue;
      if (job.scheduledDate) (out[job.scheduledDate] ??= []).push({ job, time: job.scheduledTime?.slice(0, 5) ?? "", second: false });
      if (job.scheduledSecondDate) (out[job.scheduledSecondDate] ??= []).push({ job, time: "", second: true });
    }
    for (const list of Object.values(out)) list.sort((a, b) => a.time.localeCompare(b.time));
    return out;
  }, [jobs.data, area, response]);
  const visitsByDate = useMemo(() => {
    const out: Record<string, Visit[]> = {};
    if (area || response) return out;
    for (const visit of jobs.data?.visits ?? []) (out[visit.visitDate] ??= []).push(visit);
    return out;
  }, [jobs.data, area, response]);
  const openQuote = (id: string) => router.push(`/${locale}${ADMIN_PATHS.quotes}?id=${id}`);

  const todayKey = dayKey(now);
  const monthTitle = new Date(cal.y, cal.m, 1).toLocaleDateString(loc, { month: "long", year: "numeric" });
  const weekdays = Array.from({ length: 7 }, (_, i) => new Date(2026, 9, 19 + i).toLocaleDateString(loc, { weekday: "short" }));
  const open = (id: string) => router.push(`/${locale}${ADMIN_PATHS.orders}/${id}`);
  const shift = (delta: number) => setCal((c) => ({ y: new Date(c.y, c.m + delta, 1).getFullYear(), m: new Date(c.y, c.m + delta, 1).getMonth() }));

  const chipOf = (entry: { job: Job; time: string; second: boolean }) => {
    const colours = CHIP[entry.job.status];
    const team = [entry.job.teamName, entry.job.teamArea].filter(Boolean).join(" · ");
    return {
      label: `${serviceName(entry.job.serviceType)} · ${entry.job.contactName.trim().split(/\s+/)[0] ?? ""}`,
      title: [entry.job.reference, entry.second ? tx("secondDay") : entry.time, team || tx("noTeam"), entry.job.areaName ?? tx("noArea")].filter(Boolean).join(" · "),
      bg: colours.bg,
      fg: colours.fg,
      dot: STATUS_DOT[entry.job.status],
    };
  };

  const inMonth = (d: Date) => d.getMonth() === cal.m;
  // Phones list the days with jobs, and the days shut by the office or a holiday (not every Sunday).
  const agenda = grid.filter((d) => {
    const info = dayInfo.get(dayKey(d));
    return inMonth(d) && ((byDate[dayKey(d)] ?? []).length > 0 || (visitsByDate[dayKey(d)] ?? []).length > 0 || Boolean(info?.blocked || info?.holiday));
  });
  const navBtn = { width: 38, height: 38, display: "grid", placeItems: "center", border: "1px solid #e3e5de", borderRadius: 6, background: "#ffffff", color: "#252b28", padding: 0 } as const;

  return (
    <AdminShell view="calendar">
      <section data-screen-label="Calendar" style={{ display: "flex", flexDirection: "column", gap: 18 }}>
        <div>
          <h1 style={{ fontSize: 30, fontWeight: 600, letterSpacing: rtl ? 0 : "-0.9px", lineHeight: 1.2 }}>{tx("title")}</h1>
          <p style={{ color: "#737870", fontSize: 13, marginTop: 6 }}>{tx("sub")}</p>
        </div>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>
          <h2 style={{ fontSize: 19, fontWeight: 600, letterSpacing: rtl ? 0 : "-0.3px" }}>{monthTitle}</h2>
          <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
            <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 12, fontWeight: 600, color: "#4a514d" }}>
              {tx("area")}
              <select
                value={area}
                onChange={(event) => setArea(event.target.value)}
                style={{ height: 38, padding: "0 10px", border: "1px solid #e3e5de", borderRadius: 6, background: "#ffffff", fontSize: 12.5, color: "#252b28" }}
              >
                <option value="">{tx("allAreas")}</option>
                {areas.map((zone) => (
                  <option key={zone.id} value={zone.id}>
                    {zone.name}
                  </option>
                ))}
                <option value={NO_AREA}>{tx("noArea")}</option>
              </select>
            </label>
            <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 12, fontWeight: 600, color: "#4a514d" }}>
              {tx("teamResponse")}
              <select value={response} onChange={(event) => setResponse(event.target.value)}
                style={{ height: 38, padding: "0 10px", border: "1px solid #e3e5de", borderRadius: 6, background: "#ffffff", fontSize: 12.5 }}>
                <option value="">{tx("allResponses")}</option>
                {(["pending", "accepted", "rejected"] as const).map((status) => <option key={status} value={status}>{tx(status)}</option>)}
              </select>
            </label>
            <div style={{ display: "flex", gap: 6 }}>
              <button type="button" className={styles.navBtn} aria-label={tx("prevMonth")} title={tx("prevMonth")} onClick={() => shift(-1)} style={navBtn}>
                <Chevron d={rtl ? "M9 18l6-6-6-6" : "M15 18l-6-6 6-6"} />
              </button>
              <button type="button" className={styles.navBtn} onClick={() => setCal({ y: now.getFullYear(), m: now.getMonth() })} style={{ minHeight: 38, padding: "0 14px", border: "1px solid #e3e5de", borderRadius: 6, background: "#ffffff", color: "#252b28", fontSize: 12, fontWeight: 600 }}>
                {tx("today")}
              </button>
              <button type="button" className={styles.navBtn} aria-label={tx("nextMonth")} title={tx("nextMonth")} onClick={() => shift(1)} style={navBtn}>
                <Chevron d={rtl ? "M15 18l-6-6 6-6" : "M9 18l6-6-6-6"} />
              </button>
            </div>
          </div>
        </div>

        {jobs.isError || availability.isError ? <div className="a-note is-error">{tx("loadFailed")}</div> : null}

        <div className={styles.wideOnly} style={{ flexDirection: "column", background: "#ffffff", border: "1px solid #e3e5de", borderRadius: 10, overflow: "hidden", boxShadow: "0 12px 36px #202a2308" }}>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(7,minmax(0,1fr))", background: "#fafaf7" }}>
            {weekdays.map((label) => (
              <span key={label} style={{ padding: "10px 12px", fontSize: 11, fontWeight: 650, color: "#737870" }}>
                {label}
              </span>
            ))}
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(7,minmax(0,1fr))" }}>
            {grid.map((day) => {
              const key = dayKey(day);
              const items = byDate[key] ?? [];
              const dayVisits = visitsByDate[key] ?? [];
              const shownVisits = dayVisits.slice(0, Math.max(0, 3 - Math.min(items.length, 3)));
              const hidden = items.length + dayVisits.length - Math.min(items.length, 3) - shownVisits.length;
              const customers = new Set(items.map((entry) => entry.job.id)).size + dayVisits.length;
              const month = inMonth(day);
              const today = key === todayKey;
              const info = dayInfo.get(key);
              const shut = shutLabel(info);
              const dateLabel = day.toLocaleDateString(loc, { weekday: "long", day: "numeric", month: "long" });
              return (
                <div
                  key={key}
                  role="button"
                  tabIndex={0}
                  aria-label={tx("openDay", { d: dateLabel })}
                  onClick={() => setOpenDay(key)}
                  onKeyDown={(event) => {
                    if (event.target !== event.currentTarget) return;
                    if (event.key === "Enter" || event.key === " ") {
                      event.preventDefault();
                      setOpenDay(key);
                    }
                  }}
                  className={styles.dayCell}
                  style={{ minHeight: 116, padding: 8, borderTop: "1px solid #eef0ea", borderInlineEnd: "1px solid #eef0ea", background: shut ? SHUT_BG : month ? "#ffffff" : "#fafaf7", opacity: month ? 1 : 0.75, display: "flex", flexDirection: "column", gap: 4, minWidth: 0, cursor: "pointer" }}
                >
                  <span style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 4 }}>
                    <span style={{ width: 24, height: 24, display: "grid", placeItems: "center", borderRadius: "50%", background: today ? "#d71635" : "transparent", color: today ? "#ffffff" : month ? "#252b28" : "#c4c7bf", fontSize: 12, fontWeight: 600, fontVariantNumeric: "tabular-nums" }}>
                      {day.getDate()}
                    </span>
                    {customers ? (
                      <small title={tx("dayCount", { n: customers })} style={{ minWidth: 20, height: 18, padding: "0 6px", borderRadius: 999, background: "#f1f2ee", color: "#4a514d", fontSize: 10.5, fontWeight: 700, display: "grid", placeItems: "center", fontVariantNumeric: "tabular-nums" }}>
                        {customers}
                      </small>
                    ) : null}
                  </span>
                  {shut ? (
                    <small style={{ fontSize: 10.5, fontWeight: 650, color: info?.blocked && !info.holiday && !info.closed ? "#b7122b" : "#737870", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }} title={shut}>
                      {shut}
                    </small>
                  ) : null}
                  {items.slice(0, 3).map((entry, i) => {
                    const chip = chipOf(entry);
                    return (
                      <button
                        key={`${entry.job.id}-${i}`}
                        type="button"
                        className={styles.chip}
                        title={chip.title}
                        onClick={(event) => {
                          event.stopPropagation();
                          open(entry.job.id);
                        }}
                        style={{
                          display: "flex",
                          alignItems: "center",
                          gap: 5,
                          width: "100%",
                          minWidth: 0,
                          padding: "3px 6px",
                          border: 0,
                          borderRadius: 4,
                          background: chip.bg,
                          color: chip.fg,
                          fontSize: 11,
                          fontWeight: 600,
                          textAlign: "start",
                        }}
                      >
                        <i style={{ display: "block", width: 5, height: 5, borderRadius: "50%", background: chip.dot, flex: "none" }} />
                        <span style={{ minWidth: 0, overflow: "hidden", whiteSpace: "nowrap", textOverflow: "ellipsis" }}>{chip.label}</span>
                      </button>
                    );
                  })}
                  {shownVisits.map((visit) => (
                    <button
                      key={visit.id}
                      type="button"
                      className={styles.chip}
                      title={[visit.number, visit.visitTime, visit.visitBy].filter(Boolean).join(" · ")}
                      onClick={(event) => {
                        event.stopPropagation();
                        openQuote(visit.id);
                      }}
                      style={{ display: "flex", alignItems: "center", gap: 5, width: "100%", minWidth: 0, padding: "3px 6px", border: 0, borderRadius: 4, background: "#eef2fb", color: "#3d5a99", fontSize: 11, fontWeight: 600, textAlign: "start" }}
                    >
                      <i style={{ display: "block", width: 5, height: 5, borderRadius: "50%", background: "#3d5a99", flex: "none" }} />
                      <span style={{ minWidth: 0, overflow: "hidden", whiteSpace: "nowrap", textOverflow: "ellipsis" }}>
                        {tx("visit")} · {(visit.company || visit.customerName).trim().split(/\s+/)[0]}
                      </span>
                    </button>
                  ))}
                  {hidden > 0 ? <small style={{ fontSize: 10.5, color: "#737870", padding: "0 6px" }}>{tx("more", { n: hidden })}</small> : null}
                </div>
              );
            })}
          </div>
        </div>

        <div className={styles.narrowOnly} style={{ flexDirection: "column", gap: 10 }}>
          <label style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, padding: "10px 14px", background: "#ffffff", border: "1px solid #e3e5de", borderRadius: 10, fontSize: 13, fontWeight: 600, color: "#4a514d" }}>
            {tx("pickDay")}
            <input
              type="date"
              value=""
              onChange={(event) => {
                if (event.target.value) setOpenDay(event.target.value);
              }}
              style={{ height: 38, padding: "0 10px", border: "1px solid #cfd3cb", borderRadius: 6, background: "#ffffff", fontSize: 13, color: "#252b28" }}
            />
          </label>
          {agenda.map((day) => (
            <div key={dayKey(day)} style={{ background: dayInfo.get(dayKey(day))?.blocked || dayInfo.get(dayKey(day))?.holiday ? SHUT_BG : "#ffffff", border: "1px solid #e3e5de", borderRadius: 10, padding: "12px 14px", display: "flex", flexDirection: "column", gap: 8 }}>
              <button
                type="button"
                onClick={() => setOpenDay(dayKey(day))}
                style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, padding: 0, border: 0, background: "transparent", color: "#252b28", textAlign: "start" }}
              >
                <b style={{ fontSize: 13, fontWeight: 650 }}>{day.toLocaleDateString(loc, { weekday: "long", day: "numeric", month: "long" })}</b>
                <small style={{ fontSize: 11.5, fontWeight: 650, color: "#737870" }}>{shutLabel(dayInfo.get(dayKey(day))) ?? ""}</small>
              </button>
              {(visitsByDate[dayKey(day)] ?? []).map((visit) => (
                <button
                  key={visit.id}
                  type="button"
                  onClick={() => openQuote(visit.id)}
                  style={{ display: "flex", alignItems: "center", gap: 8, width: "100%", minHeight: 44, padding: "8px 10px", border: 0, borderRadius: 6, background: "#eef2fb", color: "#3d5a99", fontSize: 13, fontWeight: 600, textAlign: "start" }}
                >
                  <i style={{ display: "block", width: 6, height: 6, borderRadius: "50%", background: "#3d5a99", flex: "none" }} />
                  <span style={{ flex: 1 }}>
                    {tx("visit")} · {visit.company || visit.customerName}
                  </span>
                  <small style={{ fontSize: 11.5, fontWeight: 500 }}>{visit.visitTime ?? ""}</small>
                </button>
              ))}
              {(byDate[dayKey(day)] ?? []).map((entry, i) => {
                const chip = chipOf(entry);
                return (
                  <button
                    key={`${entry.job.id}-${i}`}
                    type="button"
                    onClick={() => open(entry.job.id)}
                    style={{ display: "flex", alignItems: "center", gap: 8, width: "100%", minHeight: 44, padding: "8px 10px", border: 0, borderRadius: 6, background: chip.bg, color: chip.fg, fontSize: 13, fontWeight: 600, textAlign: "start" }}
                  >
                    <i style={{ display: "block", width: 6, height: 6, borderRadius: "50%", background: chip.dot, flex: "none" }} />
                    <span style={{ flex: 1 }}>{chip.label}</span>
                    <small style={{ fontSize: 11.5, fontWeight: 500 }}>{entry.second ? tx("secondDay") : entry.time}</small>
                  </button>
                );
              })}
            </div>
          ))}
          {agenda.length === 0 && !jobs.isLoading ? <p style={{ padding: "30px 10px", textAlign: "center", color: "#737870", fontSize: 13 }}>{tx("noJobs")}</p> : null}
        </div>
      </section>
      {openDay ? <DayPanel date={openDay} canEditDay={canEdit} onDay={setOpenDay} onClose={() => setOpenDay(null)} /> : null}
    </AdminShell>
  );
}

function Chevron({ d }: { d: string }) {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={d} />
    </svg>
  );
}
