"use client";

import { publicHolidayOn } from "@mon/core";
import { useEffect, useMemo, useState } from "react";

import { useI18n } from "@/lib/i18n/provider";
import { useLiveAvailability } from "@/lib/live/useLiveData";
import { ErrorText, Icon, focusRing } from "./ui";

/**
 * The booking calendar: a month of the days a job can be placed on, as
 * `GET /api/availability` gives them (lead time, the closed weekday, public
 * holidays, days the office closed). Shared by the planner's schedule step
 * and the customer's account, where an offer is accepted or a new date asked
 * for: a closed day is struck through before anyone picks it, instead of
 * being refused after.
 */

export function useMonthCursor(value: string) {
  return useState(() => {
    const base = /^\d{4}-\d{2}-\d{2}$/.test(value) ? new Date(`${value}T00:00:00Z`) : new Date();
    return { year: base.getUTCFullYear(), month: base.getUTCMonth() + 1 };
  });
}

/** The month grid both calendars draw; they differ only in which days are open. */
export function MonthGrid({
  year,
  month,
  value,
  open,
  onShift,
  onChange,
  busy = false,
  second,
}: {
  year: number;
  month: number;
  value: string;
  open: (iso: string) => boolean;
  /** The second day a long job also takes, marked next to the chosen one. */
  second?: string | undefined;
  onShift: (by: number) => void;
  onChange: (iso: string) => void;
  busy?: boolean;
}) {
  const { t, locale, formatDate } = useI18n();

  const weekdays = useMemo(() => {
    const format = new Intl.DateTimeFormat(locale, { weekday: "short", timeZone: "UTC" });
    // 1 January 2024 was a Monday, and the grid starts on Monday.
    return Array.from({ length: 7 }, (_, index) => format.format(new Date(Date.UTC(2024, 0, 1 + index))));
  }, [locale]);

  const first = new Date(Date.UTC(year, month - 1, 1));
  const title = new Intl.DateTimeFormat(locale, { month: "long", year: "numeric", timeZone: "UTC" }).format(first);
  const leading = (first.getUTCDay() + 6) % 7;
  const length = new Date(Date.UTC(year, month, 0)).getUTCDate();

  const nav = `grid size-8 place-items-center rounded-md text-text-default hover:bg-surface-sunken ${focusRing}`;

  return (
    <div className="flex flex-col gap-3" aria-busy={busy}>
      <div className="flex items-center justify-between">
        <button type="button" className={nav} onClick={() => onShift(-1)} aria-label={t("plan.schedule.prevMonth")}>
          <Icon name="back" size={16} className="rtl:-scale-x-100" />
        </button>
        <p className="font-display text-body font-bold text-text-heading">{title}</p>
        <button type="button" className={nav} onClick={() => onShift(1)} aria-label={t("plan.schedule.nextMonth")}>
          <Icon name="arrow" size={16} className="rtl:-scale-x-100" />
        </button>
      </div>

      <div className="grid grid-cols-7 gap-1 text-center">
        {weekdays.map((day) => (
          <span key={day} className="py-1 text-caption font-semibold text-text-default">
            {day}
          </span>
        ))}
        {Array.from({ length: leading }, (_, index) => (
          <span key={`lead-${index}`} aria-hidden="true" />
        ))}
        {Array.from({ length }, (_, index) => {
          const day = index + 1;
          const iso = `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
          const holiday = publicHolidayOn(iso);
          const holidayLabel = holiday ? `${t("plan.schedule.publicHoliday")} (${holiday.name})` : undefined;
          const selectable = !holiday && open(iso);
          const chosen = selectable && iso === value;
          const follows = Boolean(value) && iso === second;

          return (
            <button
              key={iso}
              type="button"
              disabled={!selectable}
              aria-pressed={chosen}
              aria-label={holidayLabel ? `${formatDate(iso)} · ${holidayLabel}` : follows ? `${formatDate(iso)} · ${t("plan.schedule.secondDay")}` : undefined}
              title={holidayLabel ?? (follows ? t("plan.schedule.secondDay") : undefined)}
              onClick={() => onChange(iso)}
              // Two states only, and no dots: a day that can be booked looks
              // bookable, every other one (past, Sunday, holiday, full, closed)
              // is faint and struck through. A holiday still names itself on hover.
              className={`flex h-10 items-center justify-center rounded-md text-body-sm ${focusRing} ${
                chosen
                  ? "bg-brand-red font-bold text-text-on-brand"
                  : follows
                    ? "bg-red-100 font-bold text-brand-red ring-2 ring-inset ring-brand-red/40"
                    : selectable
                    ? "font-semibold text-text-heading hover:bg-red-50"
                    : "cursor-not-allowed text-text-faint line-through"
              }`}
            >
              {day}
            </button>
          );
        })}
      </div>
    </div>
  );
}

export function shiftCursor(current: { year: number; month: number }, by: number) {
  const next = new Date(Date.UTC(current.year, current.month - 1 + by, 1));
  return { year: next.getUTCFullYear(), month: next.getUTCMonth() + 1 };
}

/**
 * The days a booked job can be placed on: open working days after the lead
 * time — no Sundays, no public holidays, no days the office closed. There is
 * no daily limit, so every open day is simply free.
 */
export const nextDay = (iso: string) => {
  const date = new Date(`${iso}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + 1);
  return date.toISOString().slice(0, 10);
};

/** Days a booking cannot run into: closed weekday, public holiday, closed by the office. */
const SHUT = new Set(["closed", "holiday", "blocked"]);

export function AvailabilityMonth({
  value,
  onChange,
  twoDays = false,
  onInvalid,
}: {
  value: string;
  onChange: (iso: string) => void;
  /** The job also takes the following day. */
  twoDays?: boolean;
  /** The chosen day turned out not to work (its next day is shut). */
  onInvalid?: (iso: string) => void;
}) {
  const { t } = useI18n();
  const [cursor, setCursor] = useMonthCursor(value);
  const { data, isLoading, isError } = useLiveAvailability(cursor.year, cursor.month);
  // The day after the last of the month is in the next month.
  const following = shiftCursor(cursor, 1);
  const { data: nextData } = useLiveAvailability(following.year, following.month);

  const days = useMemo(() => {
    const map = new Map<string, { status: string }>();
    for (const day of [...(data?.days ?? []), ...(nextData?.days ?? [])]) map.set(String(day.date), day);
    return map;
  }, [data, nextData]);

  const nextOpen = (iso: string) => {
    const next = nextDay(iso);
    if (publicHolidayOn(next)) return false;
    const status = days.get(next)?.status;
    return !status || !SHUT.has(status);
  };
  const open = (iso: string) => days.get(iso)?.status === "free" && (!twoDays || nextOpen(iso));

  // A day chosen before we knew the job takes two days, or in an earlier visit.
  const known = days.has(value) && days.has(nextDay(value));
  useEffect(() => {
    if (twoDays && value && known && !nextOpen(value)) onInvalid?.(value);
    // nextOpen reads `days`, which `known` already follows.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [twoDays, value, known]);

  return (
    <>
      <MonthGrid
        year={cursor.year}
        month={cursor.month}
        value={value}
        busy={isLoading}
        open={open}
        second={twoDays && value ? nextDay(value) : undefined}
        onShift={(by) => setCursor((current) => shiftCursor(current, by))}
        onChange={onChange}
      />
      {isError ? <ErrorText>{t("plan.schedule.availabilityFailed")}</ErrorText> : null}
    </>
  );
}

