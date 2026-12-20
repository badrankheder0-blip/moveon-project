"use client";

import { insurance } from "@mon/core";
import { useId, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";

import { dateTag } from "@/lib/admin/format";
import type { Locale } from "@/lib/i18n/config";

const BORDER = "#cfd3cb";
const RED = "#d71635";

export const controlStyle = (invalid?: boolean, disabled?: boolean): CSSProperties => ({
  width: "100%",
  height: 40,
  padding: "0 11px",
  border: `1px solid ${invalid ? RED : BORDER}`,
  borderRadius: 7,
  background: disabled ? "#f6f7f3" : "#ffffff",
  fontSize: 13.5,
  color: "#252b28",
  minWidth: 0,
});

export interface ControlProps<V> {
  id?: string;
  value: V;
  onChange: (value: V) => void;
  disabled?: boolean;
  invalid?: boolean;
}

export function FieldShell({
  label,
  german,
  required,
  error,
  hint,
  tag,
  htmlFor,
  children,
  wide,
  bare,
}: {
  label: string;
  german?: string | undefined;
  required?: boolean | undefined;
  error?: string | null | undefined;
  hint?: string | undefined;
  tag?: ReactNode;
  htmlFor?: string | undefined;
  children: ReactNode;
  wide?: boolean | undefined;
  bare?: boolean | undefined;
}) {
  return (
    <div data-field-error={error ? "true" : undefined} style={{ display: "flex", flexDirection: "column", gap: 6, minWidth: 0, gridColumn: wide ? "1 / -1" : undefined }}>
      {bare ? null : (
        <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
          <span style={{ display: "flex", alignItems: "baseline", gap: 8, flexWrap: "wrap" }}>
            <label htmlFor={htmlFor} style={{ fontSize: 13, fontWeight: 600, color: "#1d2220", lineHeight: 1.35 }}>
              {label}
              {required ? <span aria-hidden="true" style={{ color: RED, marginInlineStart: 3 }}>*</span> : null}
            </label>
            {tag}
          </span>
          {german ? (
            <small lang="de" style={{ fontSize: 11, color: "#8a8f86", fontStyle: "italic", textAlign: "start" }}>
              <bdi>{german}</bdi>
            </small>
          ) : null}
        </div>
      )}
      {children}
      {hint ? <small style={{ fontSize: 11.5, color: "#737870", lineHeight: 1.45 }}>{hint}</small> : null}
      {error ? (
        <small role="alert" style={{ fontSize: 11.5, color: "#b7122b", fontWeight: 600 }}>
          {error}
        </small>
      ) : null}
    </div>
  );
}

export function TextControl({ id, value, onChange, disabled, invalid, type = "text", ltr, placeholder }: ControlProps<string> & { type?: "text" | "email" | "tel" | "url"; ltr?: boolean; placeholder?: string }) {
  return (
    <input
      id={id}
      type={type}
      dir={ltr ? "ltr" : "auto"}
      value={value}
      disabled={disabled}
      aria-invalid={invalid || undefined}
      placeholder={placeholder}
      onChange={(event) => onChange(event.target.value)}
      style={{ ...controlStyle(invalid, disabled), textAlign: "start" }}
    />
  );
}

export function LongTextControl({ id, value, onChange, disabled, invalid }: ControlProps<string>) {
  return (
    <textarea
      id={id}
      dir="auto"
      value={value}
      rows={4}
      disabled={disabled}
      aria-invalid={invalid || undefined}
      onChange={(event) => onChange(event.target.value)}
      style={{ ...controlStyle(invalid, disabled), height: "auto", minHeight: 96, padding: "10px 11px", lineHeight: 1.5, resize: "vertical", fontFamily: "inherit" }}
    />
  );
}

export function NumberControl({ id, value, onChange, disabled, invalid, suffix, maxLength = 9 }: ControlProps<string> & { suffix?: string | undefined; maxLength?: number }) {
  return (
    <Affix suffix={suffix}>
      <input
        id={id}
        dir="ltr"
        inputMode="numeric"
        value={value}
        maxLength={maxLength}
        disabled={disabled}
        aria-invalid={invalid || undefined}
        onChange={(event) => onChange(event.target.value.replace(/[^\d]/g, ""))}
        style={{ ...controlStyle(invalid, disabled), fontVariantNumeric: "tabular-nums", paddingInlineEnd: suffix ? 38 : 11 }}
      />
    </Affix>
  );
}

function Affix({ suffix, children }: { suffix?: string | undefined; children: ReactNode }) {
  if (!suffix) return <>{children}</>;
  return (
    <span dir="ltr" style={{ position: "relative", display: "block" }}>
      {children}
      <span aria-hidden="true" style={{ position: "absolute", right: 11, top: "50%", transform: "translateY(-50%)", fontSize: 12.5, color: "#737870", pointerEvents: "none" }}>
        {suffix}
      </span>
    </span>
  );
}

const PLAIN_EURO = new Intl.NumberFormat("de-DE", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

function euroText(value: string): string {
  return /^\d+(\.\d+)?$/.test(value) ? PLAIN_EURO.format(Number(value)) : value;
}

export function MoneyControl({ id, value, onChange, disabled, invalid }: ControlProps<string>) {
  const [editing, setEditing] = useState<string | null>(null);
  return (
    <Affix suffix="€">
      <input
        id={id}
        dir="ltr"
        inputMode="decimal"
        placeholder="0,00"
        value={editing ?? euroText(value)}
        disabled={disabled}
        aria-invalid={invalid || undefined}
        onFocus={() => setEditing(euroText(value))}
        onChange={(event) => setEditing(event.target.value)}
        onBlur={() => {
          const raw = (editing ?? "").trim();
          const parsed = insurance.parseEuro(raw);
          setEditing(null);
          const next = parsed ?? raw;
          if (next !== value) onChange(next);
        }}
        style={{ ...controlStyle(invalid, disabled), paddingRight: 30, textAlign: "right", fontVariantNumeric: "tabular-nums" }}
      />
    </Affix>
  );
}

export function DecimalControl({ id, value, onChange, disabled, invalid, suffix = "%" }: ControlProps<string> & { suffix?: string }) {
  const [editing, setEditing] = useState<string | null>(null);
  const shown = /^\d+(\.\d+)?$/.test(value) ? insurance.formatDecimal(value) : value;
  return (
    <Affix suffix={suffix}>
      <input
        id={id}
        dir="ltr"
        inputMode="decimal"
        placeholder="0"
        value={editing ?? shown}
        disabled={disabled}
        aria-invalid={invalid || undefined}
        onFocus={() => setEditing(shown)}
        onChange={(event) => setEditing(event.target.value)}
        onBlur={() => {
          const raw = (editing ?? "").trim();
          const parsed = insurance.parseDecimal(raw);
          setEditing(null);
          const next = parsed ?? raw;
          if (next !== value) onChange(next);
        }}
        style={{ ...controlStyle(invalid, disabled), paddingRight: 30, textAlign: "right", fontVariantNumeric: "tabular-nums" }}
      />
    </Affix>
  );
}

function maskDate(raw: string): string {
  const digits = raw.replace(/[^\d]/g, "").slice(0, 8);
  if (raw.includes(".")) return raw.replace(/[^\d.]/g, "").slice(0, 10);
  if (digits.length > 4) return `${digits.slice(0, 2)}.${digits.slice(2, 4)}.${digits.slice(4)}`;
  if (digits.length > 2) return `${digits.slice(0, 2)}.${digits.slice(2)}`;
  return digits;
}

export function DateControl({ id, value, onChange, disabled, invalid, locale }: ControlProps<string> & { locale: Locale }) {
  const [editing, setEditing] = useState<string | null>(null);
  const picker = useRef<HTMLInputElement>(null);
  const iso = /^\d{4}-\d{2}-\d{2}$/.test(value);
  const shown = iso ? insurance.formatDateDE(value) : value;
  return (
    <span dir="ltr" style={{ position: "relative", display: "block" }}>
      <input
        id={id}
        dir="ltr"
        inputMode="numeric"
        placeholder={locale === "de" ? "TT.MM.JJJJ" : "dd.mm.yyyy"}
        value={editing ?? shown}
        disabled={disabled}
        aria-invalid={invalid || undefined}
        onFocus={() => setEditing(shown)}
        onChange={(event) => setEditing(maskDate(event.target.value))}
        onBlur={() => {
          const raw = (editing ?? "").trim();
          const parsed = insurance.parseDateDE(raw);
          setEditing(null);
          const next = parsed ?? raw;
          if (next !== value) onChange(next);
        }}
        style={{ ...controlStyle(invalid, disabled), paddingRight: 40, fontVariantNumeric: "tabular-nums" }}
      />
      <button
        type="button"
        tabIndex={-1}
        disabled={disabled}
        aria-hidden="true"
        onClick={() => {
          const input = picker.current;
          if (!input) return;
          input.value = iso ? value : "";
          if (typeof input.showPicker === "function") input.showPicker();
          else input.click();
        }}
        style={{ position: "absolute", right: 4, top: 4, width: 32, height: 32, display: "grid", placeItems: "center", border: 0, borderRadius: 6, background: "transparent", color: "#737870", padding: 0 }}
      >
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
          <path d="M8 2v4M16 2v4M3 10h18M5 4h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z" />
        </svg>
      </button>
      <input
        ref={picker}
        type="date"
        tabIndex={-1}
        aria-hidden="true"
        onChange={(event) => {
          if (event.target.value) onChange(event.target.value);
        }}
        style={{ position: "absolute", right: 0, bottom: 0, width: 1, height: 1, opacity: 0, pointerEvents: "none" }}
      />
    </span>
  );
}

const chipStyle = (on: boolean, disabled?: boolean): CSSProperties => ({
  display: "inline-flex",
  alignItems: "center",
  gap: 6,
  minHeight: 36,
  padding: "6px 12px",
  border: `1px solid ${on ? "#252b28" : BORDER}`,
  borderRadius: 999,
  background: on ? "#252b28" : "#ffffff",
  color: on ? "#ffffff" : "#252b28",
  fontSize: 12.5,
  fontWeight: 600,
  textAlign: "start",
  cursor: disabled ? "default" : "pointer",
  opacity: disabled && !on ? 0.65 : 1,
});

export function SelectControl({
  id,
  value,
  onChange,
  disabled,
  invalid,
  options,
  locale,
  placeholder,
  asChips,
}: ControlProps<string> & { options: readonly insurance.InsuranceOption[]; locale: Locale; placeholder: string; asChips?: boolean }) {
  const chips = asChips ?? options.length <= 4;
  if (chips) {
    return (
      <div id={id} role="radiogroup" aria-invalid={invalid || undefined} style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
        {options.map((option) => (
          <button key={option.key} type="button" role="radio" aria-checked={value === option.key} disabled={disabled} onClick={() => onChange(option.key)} style={chipStyle(value === option.key, disabled)}>
            {option.label[locale]}
          </button>
        ))}
      </div>
    );
  }
  return (
    <select id={id} value={value} disabled={disabled} aria-invalid={invalid || undefined} onChange={(event) => onChange(event.target.value)} style={{ ...controlStyle(invalid, disabled), paddingInlineEnd: 28 }}>
      <option value="">{placeholder}</option>
      {options.map((option) => (
        <option key={option.key} value={option.key}>
          {option.label[locale]}
        </option>
      ))}
    </select>
  );
}

export function MultiSelectControl({ id, value, onChange, disabled, invalid, options, locale }: ControlProps<readonly string[]> & { options: readonly insurance.InsuranceOption[]; locale: Locale }) {
  const toggle = (option: insurance.InsuranceOption) => {
    if (value.includes(option.key)) return onChange(value.filter((key) => key !== option.key));
    if (option.exclusive) return onChange([option.key]);
    const exclusive = new Set(options.filter((item) => item.exclusive).map((item) => item.key));
    onChange([...value.filter((key) => !exclusive.has(key)), option.key]);
  };
  return (
    <div id={id} role="group" data-invalid={invalid || undefined} style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
      {options.map((option) => {
        const on = value.includes(option.key);
        return (
          <button key={option.key} type="button" aria-pressed={on} disabled={disabled} onClick={() => toggle(option)} style={chipStyle(on, disabled)}>
            {on ? (
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M5 12l5 5L20 7" />
              </svg>
            ) : null}
            {option.label[locale]}
          </button>
        );
      })}
    </div>
  );
}

export function YesNoControl({ id, value, onChange, disabled, invalid, yes, no }: ControlProps<string> & { yes: string; no: string }) {
  return (
    <div id={id} role="radiogroup" aria-invalid={invalid || undefined} style={{ display: "inline-flex", padding: 3, gap: 3, border: `1px solid ${invalid ? RED : "#e3e5de"}`, borderRadius: 9, background: "#ffffff", alignSelf: "flex-start" }}>
      {(["yes", "no"] as const).map((key) => {
        const on = value === key;
        return (
          <button
            key={key}
            type="button"
            role="radio"
            aria-checked={on}
            disabled={disabled}
            onClick={() => onChange(key)}
            style={{ minWidth: 64, minHeight: 32, padding: "0 14px", border: 0, borderRadius: 7, background: on ? (key === "yes" ? "#252b28" : "#4a514d") : "transparent", color: on ? "#ffffff" : "#4a514d", fontSize: 12.5, fontWeight: 650 }}
          >
            {key === "yes" ? yes : no}
          </button>
        );
      })}
    </div>
  );
}

export function CheckboxControl({ id, value, onChange, disabled, invalid, label, german }: ControlProps<boolean> & { label: ReactNode; german?: string | undefined }) {
  const auto = useId();
  const inputId = id ?? auto;
  return (
    <label htmlFor={inputId} style={{ display: "flex", alignItems: "flex-start", gap: 10, padding: "12px 14px", border: `1px solid ${invalid ? RED : "#e3e5de"}`, borderRadius: 9, background: value ? "#f6faf6" : "#ffffff", cursor: disabled ? "default" : "pointer" }}>
      <input id={inputId} type="checkbox" checked={value} disabled={disabled} onChange={(event) => onChange(event.target.checked)} style={{ width: 18, height: 18, marginTop: 1, accentColor: "#252b28", flex: "none" }} />
      <span style={{ display: "flex", flexDirection: "column", gap: 2 }}>
        <span style={{ fontSize: 13, fontWeight: 600, color: "#1d2220", lineHeight: 1.4 }}>{label}</span>
        {german ? (
          <small lang="de" style={{ fontSize: 11, color: "#8a8f86", fontStyle: "italic", textAlign: "start" }}>
            <bdi>{german}</bdi>
          </small>
        ) : null}
      </span>
    </label>
  );
}

export function useCountryOptions(locale: Locale): { key: string; label: string }[] {
  return useMemo(() => {
    const names = new Intl.DisplayNames([dateTag(locale)], { type: "region" });
    const list = insurance.COUNTRY_CODES.map((code) => ({ key: code, label: names.of(code) ?? code }));
    const collator = new Intl.Collator(dateTag(locale));
    list.sort((a, b) => (a.key === "DE" ? -1 : b.key === "DE" ? 1 : collator.compare(a.label, b.label)));
    return list;
  }, [locale]);
}

export function CountryControl({ id, value, onChange, disabled, invalid, locale, placeholder }: ControlProps<string> & { locale: Locale; placeholder: string }) {
  const options = useCountryOptions(locale);
  return (
    <select id={id} value={value} disabled={disabled} aria-invalid={invalid || undefined} onChange={(event) => onChange(event.target.value)} style={{ ...controlStyle(invalid, disabled), paddingInlineEnd: 28 }}>
      <option value="">{placeholder}</option>
      {options.map((option) => (
        <option key={option.key} value={option.key}>
          {option.label}
        </option>
      ))}
    </select>
  );
}
