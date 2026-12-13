"use client";

import { useEffect, useRef, useState, type CSSProperties } from "react";

import { SERVICE_TEXT } from "@/lib/admin/format";
import { fill } from "@/lib/admin/text";
import { LOCALE_META, type Locale } from "@/lib/i18n/config";

import { CHANNELS, LANG_ORDER, TRIGGERS, VARIABLES, allLanguages, pickText, problemsOf, type CategoryView, type Message, type MessageValue, type Problem } from "./model";
import type { Tx } from "./text";

export const card: CSSProperties = { background: "#ffffff", border: "1px solid #e3e5de", borderRadius: 10, boxShadow: "0 12px 36px #202a2308" };
export const eyebrow: CSSProperties = { fontSize: 10.5, fontWeight: 650, letterSpacing: "var(--a-ls-eye)", color: "#737870" };
const label: CSSProperties = { display: "flex", flexDirection: "column", gap: 5, fontSize: 11.5, color: "#737870" };
const input: CSSProperties = { height: 40, padding: "0 12px", border: "1px solid #cfd3cb", borderRadius: 6, background: "#ffffff", fontSize: 13, color: "#252b28" };
const errorText: CSSProperties = { fontSize: 11.5, color: "#b7122b", fontWeight: 600 };
const INTL: Record<Locale, string> = { de: "de-DE", en: "en-GB", tr: "tr-TR", ar: "ar-u-nu-latn" };

function sampleValues(lang: Locale, services: (key: keyof typeof SERVICE_TEXT) => string): Record<string, string> {
  const day = new Date(Date.now() + 3 * 864e5);
  const due = new Date(Date.now() + 14 * 864e5);
  const origin = typeof window === "undefined" ? "" : window.location.origin;
  return {
    name: "Lena",
    ref: "MON-2026-48213",
    service: services("moving"),
    date: day.toLocaleDateString(INTL[lang], { weekday: "long", day: "numeric", month: "long" }),
    time: "09:00",
    total: new Intl.NumberFormat(INTL[lang], { style: "currency", currency: "EUR" }).format(1240),
    invoice: "RE-2026-0042",
    due: due.toLocaleDateString(INTL[lang], { day: "2-digit", month: "2-digit", year: "numeric" }),
    link: `${origin}/${lang}/konto/auftraege`,
    bank: "IBAN: DE89 3704 0044 0532 0130 00",
  };
}

type Field = "subject" | "body" | "name";

/**
 * One message: language, (for the office's own messages) name and trigger,
 * category, channels, subject, text with insertable variables, a live
 * preview, "Send test" and — for their own messages — "Delete".
 *
 * Nothing is saved that the publisher would refuse: at least one channel, and
 * for a custom message a German name, text and (with email) subject. The
 * field shows why instead.
 */
export function Editor({
  message,
  title,
  categories,
  uiLocale,
  lang,
  setLang,
  tx,
  testing,
  onEdit,
  onTest,
  onDelete,
}: {
  message: Message;
  title: string;
  categories: CategoryView[];
  uiLocale: Locale;
  lang: Locale;
  setLang: (l: Locale) => void;
  tx: Tx;
  testing: boolean;
  onEdit: (change: (v: MessageValue) => MessageValue) => void;
  onTest: (value: MessageValue) => void;
  onDelete: () => void;
}) {
  const { value, isSystem } = message;
  const isNew = message.ref.startsWith("new:");
  const [subject, setSubject] = useState(value.subject[lang] ?? "");
  const [body, setBody] = useState(value.body[lang] ?? "");
  const [name, setName] = useState(value.name[lang] ?? "");
  const [errors, setErrors] = useState<Partial<Record<Field | "channels", Problem>>>({});
  const caret = useRef<number | null>(null);

  // Another language, or the draft changed underneath (discard, publish).
  useEffect(() => setSubject(value.subject[lang] ?? ""), [value.subject, lang]);
  useEffect(() => setBody(value.body[lang] ?? ""), [value.body, lang]);
  useEffect(() => setName(value.name[lang] ?? ""), [value.name, lang]);
  useEffect(() => setErrors({}), [lang]);

  // The language's own words decide the preview; the service name follows it.
  const services = (key: keyof typeof SERVICE_TEXT) => SERVICE_TEXT[key][lang];
  const vars = sampleValues(lang, services);
  const dir = LOCALE_META[lang].dir;
  const emailOn = value.channels.includes("email");

  const setError = (field: Field | "channels", problem: Problem | undefined) =>
    setErrors((current) => {
      if (current[field] === problem) return current;
      const next = { ...current };
      if (problem) next[field] = problem;
      else delete next[field];
      return next;
    });

  const commit = (field: Field, text: string) => {
    const next: MessageValue = { ...value, [field]: { ...value[field], [lang]: text } };
    const problem = problemsOf(next, isSystem)[field];
    setError(field, problem);
    if (problem) return;
    if ((value[field][lang] ?? "") === text) return;
    onEdit((v) => ({ ...v, [field]: { ...v[field], [lang]: text } }));
  };

  const toggleChannel = (channel: (typeof CHANNELS)[number]) => {
    const on = value.channels.includes(channel);
    const channels = on ? value.channels.filter((c) => c !== channel) : [...value.channels, channel];
    if (!channels.length) {
      setError("channels", "errChannel");
      return;
    }
    setError("channels", undefined);
    onEdit((v) => {
      const next = { ...v, channels: v.channels.includes(channel) ? v.channels.filter((c) => c !== channel) : [...v.channels, channel] };
      if (!next.channels.length) return v;
      // An email needs a German subject; one switched on without starts from the message's name.
      if (!isSystem && channel === "email" && !on && !next.subject.de?.trim()) {
        next.subject = { ...next.subject, de: next.name.de?.trim() || allLanguages("newSubject").de! };
      }
      return next;
    });
  };

  const insert = (variable: string) => {
    const token = `{${variable}}`;
    const at = caret.current;
    const next = at == null ? `${body.replace(/\s*$/, "")}${body.trim() ? " " : ""}${token}` : `${body.slice(0, at)}${token}${body.slice(at)}`;
    setBody(next);
    commit("body", next);
    caret.current = at == null ? null : at + token.length;
  };

  const categoryName = (c: CategoryView) => pickText(c.value.name, uiLocale);

  return (
    <div style={{ ...card, padding: "18px 20px", display: "flex", flexDirection: "column", gap: 14, minWidth: 0 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 10, flexWrap: "wrap" }}>
        <div style={{ display: "flex", flexDirection: "column", gap: 2, minWidth: 0 }}>
          <b style={{ fontSize: 17, fontWeight: 650, overflowWrap: "anywhere" }}>{title}</b>
          <small style={{ fontSize: 12, color: "#737870" }}>{tx(`w_${value.trigger}`)}</small>
        </div>
        <div role="group" aria-label={tx("lang")} style={{ display: "inline-flex", flexWrap: "wrap", padding: 3, border: "1px solid #cfd3cb", borderRadius: 8 }}>
          {LANG_ORDER.map((l) => (
            <button
              key={l}
              type="button"
              lang={l}
              aria-pressed={lang === l}
              onClick={() => setLang(l)}
              style={{ minHeight: 30, padding: "0 12px", border: 0, borderRadius: 6, background: lang === l ? "#252b28" : "transparent", color: lang === l ? "#ffffff" : "#4a514d", fontSize: 12, fontWeight: 600 }}
            >
              {LOCALE_META[l].label}
            </button>
          ))}
        </div>
      </div>

      {isSystem ? <p style={{ fontSize: 12, color: "#737870", lineHeight: 1.5 }}>{tx("systemFixed")}</p> : null}
      {!value.isEnabled && !isSystem ? (
        <p style={{ fontSize: 12, color: "#5c4a00", background: "#fbf4e4", borderRadius: 6, padding: "8px 10px", lineHeight: 1.5 }}>{tx("offHint")}</p>
      ) : null}

      {!isSystem ? (
        <label style={label}>
          {tx("messageName")} · {LOCALE_META[lang].label}
          <input
            dir={dir}
            value={name}
            maxLength={200}
            aria-invalid={Boolean(errors.name)}
            onChange={(event) => setName(event.target.value)}
            onBlur={() => commit("name", name)}
            style={{ ...input, borderColor: errors.name ? "#d71635" : "#cfd3cb" }}
          />
          {errors.name ? <span style={errorText}>{tx(errors.name)}</span> : null}
        </label>
      ) : null}

      <div style={{ display: "grid", gridTemplateColumns: isSystem ? "1fr" : "repeat(auto-fit, minmax(min(100%, 200px), 1fr))", gap: 10 }}>
        <label style={label}>
          {tx("category")}
          <select
            value={value.categoryId ?? ""}
            onChange={(event) => {
              const categoryId = event.target.value || null;
              onEdit((v) => ({ ...v, categoryId }));
            }}
            style={input}
          >
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {categoryName(c)}
              </option>
            ))}
            <option value="">{tx("uncategorised")}</option>
          </select>
        </label>
        {!isSystem ? (
          <label style={label}>
            {tx("trigger")}
            <select
              value={value.trigger}
              onChange={(event) => {
                const trigger = event.target.value as MessageValue["trigger"];
                onEdit((v) => ({ ...v, trigger }));
              }}
              style={input}
            >
              {TRIGGERS.map((t) => (
                <option key={t} value={t}>
                  {tx(`w_${t}`)}
                </option>
              ))}
            </select>
          </label>
        ) : null}
      </div>

      <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
        <span style={{ fontSize: 11.5, color: "#737870" }}>{tx("channels")}</span>
        <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
          {CHANNELS.map((c) => {
            const on = value.channels.includes(c);
            return (
              <button
                key={c}
                type="button"
                aria-pressed={on}
                onClick={() => toggleChannel(c)}
                style={{ display: "inline-flex", alignItems: "center", gap: 6, minHeight: 32, padding: "0 12px", border: `1px solid ${on ? "#d71635" : "#cfd3cb"}`, borderRadius: 999, background: on ? "#fff6f6" : "#ffffff", color: on ? "#b7122b" : "#4a514d", fontSize: 12, fontWeight: 600 }}
              >
                {tx(`ch_${c}`)}
                {c !== "email" ? <span style={{ padding: "1px 6px", borderRadius: 999, background: on ? "#ffffff" : "#f1f3f5", color: "#737870", fontSize: 10, fontWeight: 600 }}>{tx("provider")}</span> : null}
              </button>
            );
          })}
        </div>
        {errors.channels ? <span style={errorText}>{tx(errors.channels)}</span> : null}
        <small style={{ fontSize: 11.5, color: "#737870", lineHeight: 1.5 }}>{tx("emailOnly")}</small>
        {!emailOn ? <small style={{ fontSize: 11.5, color: "#5c4a00", fontWeight: 600 }}>{tx("noEmailWarn")}</small> : null}
      </div>

      {emailOn ? (
        <label style={label}>
          {tx("subject")}
          <input
            dir={dir}
            value={subject}
            aria-invalid={Boolean(errors.subject)}
            onChange={(event) => setSubject(event.target.value)}
            onBlur={() => commit("subject", subject)}
            style={{ ...input, borderColor: errors.subject ? "#d71635" : "#cfd3cb" }}
          />
          {errors.subject ? <span style={errorText}>{tx(errors.subject)}</span> : null}
        </label>
      ) : null}
      <label style={label}>
        {tx("body")}
        <textarea
          dir={dir}
          value={body}
          rows={7}
          aria-invalid={Boolean(errors.body)}
          onChange={(event) => setBody(event.target.value)}
          onSelect={(event) => (caret.current = event.currentTarget.selectionStart)}
          onBlur={() => commit("body", body)}
          style={{ padding: "10px 12px", border: `1px solid ${errors.body ? "#d71635" : "#cfd3cb"}`, borderRadius: 6, background: "#ffffff", fontSize: 13, lineHeight: 1.5, color: "#252b28", resize: "vertical", fontFamily: "inherit" }}
        />
        {errors.body ? <span style={errorText}>{tx(errors.body)}</span> : null}
      </label>
      <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
        <small style={{ fontSize: 11.5, color: "#737870" }}>{tx("insert")}</small>
        {VARIABLES.map((v) => (
          <button
            key={v}
            type="button"
            dir="ltr"
            // Keeps the caret where it was in the message.
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => insert(v)}
            style={{ minHeight: 28, padding: "0 9px", border: "1px dashed #cfd3cb", borderRadius: 5, background: "#ffffff", color: "#4a514d", fontSize: 11.5, fontWeight: 600 }}
          >{`{${v}}`}</button>
        ))}
      </div>
      <div style={{ display: "flex", flexDirection: "column", gap: 8, padding: "14px 16px", borderRadius: 10, background: "#f6f7f3" }}>
        <b style={eyebrow}>{tx("preview")}</b>
        {emailOn ? (
          <b dir={dir} style={{ fontSize: 13.5, fontWeight: 650, textAlign: "start" }}>
            {fill(subject, vars)}
          </b>
        ) : null}
        <p dir={dir} style={{ fontSize: 13, lineHeight: 1.55, color: "#252b28", whiteSpace: "pre-wrap", textAlign: "start", overflowWrap: "anywhere" }}>
          {fill(body, vars)}
        </p>
      </div>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
        {!isSystem ? (
          <button type="button" className="a-btn is-line" onClick={onDelete} style={{ minHeight: 38, borderRadius: 6, fontSize: 12, color: "#4a514d" }}>
            {tx("delete")}
          </button>
        ) : (
          <span />
        )}
        <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap", justifyContent: "flex-end" }}>
          {isNew ? <small style={{ fontSize: 11.5, color: "#737870" }}>{tx("testAfterPublish")}</small> : null}
          <button
            type="button"
            className="a-btn is-line"
            disabled={testing || isNew}
            onClick={() => onTest({ ...value, subject: { ...value.subject, [lang]: subject }, body: { ...value.body, [lang]: body } })}
            style={{ minHeight: 38, borderRadius: 6, fontSize: 12, color: "#b7122b" }}
          >
            {tx("test")}
          </button>
        </div>
      </div>
    </div>
  );
}
