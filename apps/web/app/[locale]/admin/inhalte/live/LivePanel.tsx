"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";

import { useToast } from "@/app/components/admin/AdminShell";
import { useText } from "@/lib/admin/text";
import { useI18n } from "@/lib/i18n/provider";

import { ALL_LOCALES, LOCALE_NAMES, contentRef, errorText, isMedia, listEdits, listLength, sectionsOf, type Content, type ContentChange, type Loc, type PageSection } from "../_lib/cms";
import { BackLink, EditedChip, KIT_TEXT, PAGE_INFO, PlusIcon, ROLE_TEXT, UploadIcon, groupName, itemName, kit, pageName, roleOf, useMediaDialog } from "../_lib/ui";
import { TEXT } from "./live-text";

export type Mode = "edit" | "browse";

export type Outgoing =
  | { type: "mode"; mode: Mode }
  | { type: "patch"; ref: string; value: string }
  | { type: "refresh" }
  | { type: "navigate"; path: string }
  | { type: "focus"; ref: string | null };

export interface Selection {
  section: string;
  slot: string;
}

type Send = (message: Outgoing) => void;
type OpenMedia = ReturnType<typeof useMediaDialog>[0];

interface ListInfo {
  prefix: string;
  n: number;
  field: string;
  fields: string[];
}

interface GroupRef {
  section: string;
  group: string;
}

const CARD: CSSProperties = { display: "flex", flexDirection: "column", gap: 10, padding: "12px 12px 14px", border: "1px solid #eef0ea", borderRadius: 10, background: "#fcfcfa" };
const SMALL_BTN: CSSProperties = { display: "inline-flex", alignItems: "center", justifyContent: "center", gap: 6, minHeight: 30, padding: "0 10px", border: "1px solid #e3e5de", borderRadius: 8, background: "#ffffff", color: "#4a514d", fontSize: 12, fontWeight: 600 };
const HEAD: CSSProperties = { fontSize: 10, fontWeight: 700, letterSpacing: ".08em", textTransform: "uppercase", color: "#92958e" };

function listOf(c: Content, section: string, slot: string): ListInfo | null {
  const match = /^(.+?)\.(\d+)\.(.+)$/.exec(slot);
  if (!match) return null;
  const prefix = match[1] ?? "";
  const field = match[3] ?? "";
  const fields = new Set<string>([field]);
  for (const meta of c.slotsOf(section)) {
    if (!meta.slot.startsWith(`${prefix}.`)) continue;
    const rest = /^\d+\.(.+)$/.exec(meta.slot.slice(prefix.length + 1));
    if (rest?.[1]) fields.add(rest[1]);
  }
  return { prefix, n: Number(match[2]), field, fields: [...fields] };
}

export function sectionsForRoute(c: Content, route: string): string[] {
  const known = Object.entries(PAGE_INFO).filter(([section]) => section !== "chrome" && c.sections.includes(section));
  const exact = known.filter(([, info]) => info.route === route).map(([section]) => section);
  if (exact.length) return exact;
  const nested = known.filter(([, info]) => info.route !== "/" && route.startsWith(`${info.route}/`)).sort((a, b) => b[1].route.length - a[1].route.length);
  return nested[0] ? [nested[0][0]] : [];
}

export function LivePanel({ c, lang, route, selected, onSelect, send }: { c: Content; lang: Loc; route: string; selected: Selection | null; onSelect: (next: Selection | null) => void; send: Send }) {
  const [group, setGroup] = useState<GroupRef | null>(null);
  const [openMedia, mediaDialog] = useMediaDialog();

  let body: ReactNode;
  if (selected) {
    body = (
      <SelectedView
        key={`${selected.section}|${selected.slot}|${lang}`}
        c={c}
        lang={lang}
        selected={selected}
        onSelect={onSelect}
        onGroup={(next) => {
          setGroup(next);
          onSelect(null);
        }}
        send={send}
        openMedia={openMedia}
      />
    );
  } else if (group) {
    body = <GroupView key={`${group.section}|${group.group}`} c={c} lang={lang} at={group} onBack={() => setGroup(null)} send={send} openMedia={openMedia} />;
  } else {
    body = <Overview c={c} route={route} onGroup={setGroup} />;
  }

  return (
    <>
      {body}
      {mediaDialog}
    </>
  );
}

function Overview({ c, route, onGroup }: { c: Content; route: string; onGroup: (next: GroupRef) => void }) {
  const tx = useText(TEXT);
  const { locale } = useI18n();
  const here = useMemo(() => sectionsForRoute(c, route), [c, route]);
  const shared = c.sections.includes("chrome") ? ["chrome"] : [];

  const list = (sections: string[]) =>
    sections.map((section) => {
      const parts = sectionsOf(c, section);
      const refs = c.draftRefs(section);
      return (
        <div key={section} style={{ display: "flex", flexDirection: "column", gap: 2 }}>
          <b style={{ padding: "6px 8px 4px", fontSize: 12.5, fontWeight: 650, color: "#1d2220" }}>{pageName(section, locale)}</b>
          {parts.map((part) => {
            const edited = refs.some((ref) => ref.startsWith(`${section}|${part.group}.`) || ref.startsWith(`${section}|${part.group}|`));
            return (
              <button
                key={part.group}
                type="button"
                className={kit.rail}
                onClick={() => onGroup({ section, group: part.group })}
                style={{ display: "flex", alignItems: "center", gap: 9, padding: "7px 8px", border: 0, borderRadius: 8, background: "transparent", textAlign: "start", color: "#252b28", fontSize: 12.5, fontWeight: 550 }}
              >
                <span style={{ flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{groupName(part.group, locale)}</span>
                {edited ? <i style={{ display: "block", width: 7, height: 7, borderRadius: "50%", background: "#ffcb08", flex: "none" }} /> : null}
                <Chevron />
              </button>
            );
          })}
        </div>
      );
    });

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <div style={{ display: "flex", flexDirection: "column", gap: 6, padding: 14, borderRadius: 10, background: "#fff6f6", border: "1px solid #f6d3d9" }}>
        <b style={{ fontSize: 13.5, fontWeight: 650, color: "#1d2220" }}>{tx("pickTitle")}</b>
        <span style={{ fontSize: 12, lineHeight: 1.55, color: "#4a514d" }}>{tx("pickText")}</span>
        <span style={{ display: "flex", gap: 12, flexWrap: "wrap", marginTop: 4, fontSize: 11, color: "#4a514d" }}>
          <Legend style={{ outline: "1px dashed #d71635aa" }} label={tx("editable")} />
          <Legend style={{ outline: "1.5px solid #e0b100", background: "#ffcb0826" }} label={tx("edited")} />
        </span>
      </div>
      <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        <span style={HEAD}>{tx("partsHere")}</span>
        {here.length ? list(here) : <span style={{ fontSize: 12, color: "#737870", lineHeight: 1.5 }}>{tx("noParts")}</span>}
      </div>
      {shared.length ? (
        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          <span style={HEAD}>{tx("shared")}</span>
          {list(shared)}
        </div>
      ) : null}
    </div>
  );
}

function Legend({ style, label }: { style: CSSProperties; label: string }) {
  return (
    <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
      <i style={{ display: "block", width: 16, height: 10, borderRadius: 2, ...style }} />
      {label}
    </span>
  );
}

function Chevron() {
  const { locale } = useI18n();
  return (
    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="#92958e" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ flex: "none", transform: `scaleX(${locale === "ar" ? -1 : 1})` }}>
      <path d="M9 18l6-6-6-6" />
    </svg>
  );
}

function Crumbs({ section, slot }: { section: string; slot: string }) {
  const { locale } = useI18n();
  const parts = slot.split(".");
  const key = parts.slice(1, -1).join(".");
  const trail = [pageName(section, locale), groupName(parts[0] ?? slot, locale), ...(key ? [itemName(key, locale)] : [])];
  return (
    <span style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 6, fontSize: 11.5, color: "#737870" }}>
      {trail.map((part, i) => (
        <span key={`${part}-${i}`} style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
          {i ? <span aria-hidden="true">›</span> : null}
          <bdi>{part}</bdi>
        </span>
      ))}
    </span>
  );
}

function SelectedView({
  c,
  lang,
  selected,
  onSelect,
  onGroup,
  send,
  openMedia,
}: {
  c: Content;
  lang: Loc;
  selected: Selection;
  onSelect: (next: Selection | null) => void;
  onGroup: (next: GroupRef) => void;
  send: Send;
  openMedia: OpenMedia;
}) {
  const tx = useText(TEXT);
  const { locale } = useI18n();
  const { section, slot } = selected;
  const ref = `${section}|${slot}`;
  const media = isMedia(c.kindOf(section, slot));
  const neutral = c.neutral(section, slot);
  const list = useMemo(() => listOf(c, section, slot), [c, section, slot]);
  const others = ALL_LOCALES.filter((loc) => loc !== lang);

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      <BackLink
        label={tx("back")}
        rtl={locale === "ar"}
        onClick={() => {
          onSelect(null);
          send({ type: "focus", ref: null });
        }}
      />
      <Crumbs section={section} slot={slot} />
      {media ? (
        <MediaField c={c} section={section} slot={slot} openMedia={openMedia} />
      ) : (
        <>
          <TextField c={c} section={section} slot={slot} lang={lang} heading={neutral ? tx("sharedValue") : `${tx("thisLang")} · ${LOCALE_NAMES[lang]}`} onLive={(value) => send({ type: "patch", ref, value })} autoFocus />
          {neutral ? null : (
            <details style={{ border: "1px solid #eef0ea", borderRadius: 10, background: "#fcfcfa" }}>
              <summary style={{ padding: "10px 12px", fontSize: 12.5, fontWeight: 600, color: "#252b28", cursor: "pointer" }}>{tx("otherLangs")}</summary>
              <div style={{ display: "flex", flexDirection: "column", gap: 12, padding: "4px 12px 14px" }}>
                {others.map((loc) => (
                  <TextField key={loc} c={c} section={section} slot={slot} lang={loc} heading={LOCALE_NAMES[loc]} />
                ))}
              </div>
            </details>
          )}
        </>
      )}
      {list ? (
        <ItemTools
          c={c}
          section={section}
          list={list}
          onMoved={(n) => onSelect({ section, slot: `${list.prefix}.${n}.${list.field}` })}
          onRemoved={() => {
            onSelect(null);
            send({ type: "focus", ref: null });
          }}
        />
      ) : null}
      <button type="button" className={kit.outline} onClick={() => onGroup({ section, group: slot.split(".")[0] ?? slot })} style={{ ...SMALL_BTN, minHeight: 36, justifyContent: "space-between" }}>
        {tx("allFields")}
        <Chevron />
      </button>
    </div>
  );
}

function GroupView({ c, lang, at, onBack, send, openMedia }: { c: Content; lang: Loc; at: GroupRef; onBack: () => void; send: Send; openMedia: OpenMedia }) {
  const tx = useText(TEXT);
  const { locale } = useI18n();
  const entry = useMemo<PageSection | undefined>(() => sectionsOf(c, at.section).find((part) => part.group === at.group), [c, at]);

  const blocks = useMemo(() => {
    const lists = new Map<string, ListInfo>();
    const plain: { n: string; slots: string[] }[] = [];
    for (const item of entry?.items ?? []) {
      const first = item.fields[0]?.slot;
      const info = first ? listOf(c, at.section, first) : null;
      if (info) {
        if (!lists.has(info.prefix)) lists.set(info.prefix, info);
      } else plain.push({ n: item.n, slots: item.fields.map((field) => field.slot) });
    }
    return { plain, lists: [...lists.values()] };
  }, [c, at.section, entry]);

  const field = (slot: string) => (
    <TextField
      key={`${slot}|${lang}`}
      c={c}
      section={at.section}
      slot={slot}
      lang={lang}
      heading={null}
      onLive={(value) => send({ type: "patch", ref: `${at.section}|${slot}`, value })}
      onFocus={() => send({ type: "focus", ref: `${at.section}|${slot}` })}
    />
  );

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      <BackLink label={tx("back")} rtl={locale === "ar"} onClick={onBack} />
      <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
        <span style={{ fontSize: 11.5, color: "#737870" }}>{pageName(at.section, locale)}</span>
        <b style={{ fontSize: 16, fontWeight: 650, color: "#1d2220" }}>{groupName(at.group, locale)}</b>
        <span style={{ fontSize: 11.5, color: "#737870", lineHeight: 1.5 }}>{tx("emptyHint")}</span>
      </div>
      {entry?.fields.map((meta) => field(meta.slot))}
      {blocks.plain.map((item) => (
        <div key={item.n} style={CARD}>
          <b style={{ fontSize: 11.5, fontWeight: 650, color: "#737870" }}>
            <bdi>{itemName(item.n, locale)}</bdi>
          </b>
          {item.slots.map((slot) => field(slot))}
        </div>
      ))}
      {blocks.lists.map((list) => {
        const count = listLength(c, at.section, list.prefix, list.fields);
        return (
          <div key={list.prefix} style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            {Array.from({ length: count }, (_, i) => i + 1).map((n) => (
              <div key={n} style={CARD}>
                <ItemTools c={c} section={at.section} list={{ ...list, n }} compact onMoved={() => undefined} onRemoved={() => undefined} />
                {list.fields.map((name) => {
                  const slot = `${list.prefix}.${n}.${name}`;
                  return isMedia(c.kindOf(at.section, slot)) ? <MediaField key={slot} c={c} section={at.section} slot={slot} openMedia={openMedia} /> : field(slot);
                })}
              </div>
            ))}
            <AddItem c={c} section={at.section} list={list} />
          </div>
        );
      })}
      {entry?.media.map((meta) => <MediaField key={meta.slot} c={c} section={at.section} slot={meta.slot} openMedia={openMedia} />)}
    </div>
  );
}

function TextField({
  c,
  section,
  slot,
  lang,
  heading,
  onLive,
  onFocus,
  autoFocus,
}: {
  c: Content;
  section: string;
  slot: string;
  lang: Loc;
  heading: string | null;
  onLive?: (value: string) => void;
  onFocus?: () => void;
  autoFocus?: boolean;
}) {
  const tx = useText(TEXT);
  const rx = useText(ROLE_TEXT);
  const toast = useToast();
  const [typing, setTyping] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const pending = useRef<string | null>(null);
  const timer = useRef(0);
  const latest = useRef({ c, toast, failed: tx("saveFailed") });

  useEffect(() => {
    latest.current = { c, toast, failed: tx("saveFailed") };
  });

  const neutral = c.neutral(section, slot);
  const at: Loc | "*" = neutral ? "*" : lang;
  const current = c.value(section, slot, lang);
  const shown = typing ?? current;
  const edited = c.edited(section, slot, lang);
  const rows = Math.min(10, Math.max(neutral ? 1 : 2, Math.ceil(shown.length / 36) + (shown.split("\n").length - 1)));
  const dir = neutral ? "ltr" : lang === "ar" ? "rtl" : "ltr";

  const flush = useCallback(async () => {
    window.clearTimeout(timer.current);
    const value = pending.current;
    if (value === null) return;
    pending.current = null;
    try {
      await latest.current.c.save([{ section, slot, locale: lang, value }]);
      setTyping((prev) => (prev === value ? null : prev));
    } catch (error) {
      latest.current.toast(errorText(error, latest.current.failed));
    } finally {
      if (pending.current === null) setSaving(false);
    }
  }, [section, slot, lang]);

  useEffect(
    () => () => {
      void flush();
    },
    [flush],
  );

  const change = (value: string) => {
    setTyping(value);
    setSaving(true);
    onLive?.(value);
    pending.current = value;
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => void flush(), 700);
  };

  const reset = () => {
    window.clearTimeout(timer.current);
    pending.current = null;
    setTyping(null);
    setSaving(false);
    onLive?.(c.live(section, slot, at));
    c.revert([contentRef(section, slot, at)]).catch((error) => toast(errorText(error, tx("saveFailed"))));
  };

  const label = heading ?? `${rx(roleOf(slot))}${neutral ? ` · ${tx("sharedValue")}` : ""}`;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 5 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 8, minHeight: 22 }}>
        <span style={{ ...HEAD, letterSpacing: lang === "ar" ? 0 : HEAD.letterSpacing }}>{label}</span>
        {edited ? <EditedChip label={tx("edited")} /> : null}
        {edited ? (
          <button type="button" className={kit.pill} onClick={reset} style={{ marginInlineStart: "auto", minHeight: 22, padding: "0 9px", border: 0, borderRadius: 999, background: "#f1f1ea", color: "#4a514d", fontSize: 10.5, fontWeight: 600 }}>
            {tx("reset")}
          </button>
        ) : null}
      </div>
      <textarea
        dir={dir}
        lang={neutral ? undefined : lang}
        className={kit.field}
        value={shown}
        rows={rows}
        autoFocus={autoFocus}
        placeholder={tx("empty")}
        onChange={(event) => change(event.target.value)}
        onFocus={onFocus}
        onBlur={() => void flush()}
        style={{
          width: "100%",
          minWidth: 0,
          padding: "8px 10px",
          border: `1px solid ${edited ? "#ffcb08" : "#e3e5de"}`,
          borderRadius: 8,
          background: "#ffffff",
          color: "#1d2220",
          fontFamily: neutral ? "ui-monospace,Menlo,monospace" : "inherit",
          fontSize: neutral ? 12 : 13.5,
          lineHeight: 1.5,
          resize: "vertical",
        }}
      />
      {saving ? <small style={{ fontSize: 11, color: "#92958e" }}>{tx("saving")}</small> : edited && autoFocus ? <small style={{ fontSize: 11, color: "#7a5d00", lineHeight: 1.45 }}>{tx("draftNote")}</small> : null}
    </div>
  );
}

function MediaField({ c, section, slot, openMedia }: { c: Content; section: string; slot: string; openMedia: OpenMedia }) {
  const tx = useText(TEXT);
  const kx = useText(KIT_TEXT);
  const toast = useToast();
  const kind = c.kindOf(section, slot) === "video" ? "video" : "image";
  const src = c.value(section, slot, "de");
  const edited = c.edited(section, slot, "de");
  const original = c.original(section, slot);
  const canRestore = !edited && original !== undefined && original !== c.live(section, slot, "*");
  const save = (value: string) => c.save([{ section, slot, locale: "*", value }]);
  const fail = (error: unknown) => toast(errorText(error, kx("saveFailed")));

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
      <span style={HEAD}>{kind === "video" ? tx("video") : tx("image")}</span>
      <button
        type="button"
        onClick={() => openMedia({ kind, current: src, onApply: save })}
        style={{ position: "relative", aspectRatio: "16/10", padding: 0, borderRadius: 10, overflow: "hidden", background: "#f1f1ea", border: `1px solid ${edited ? "#ffcb08" : "#e3e5de"}` }}
      >
        {src ? (
          kind === "video" ? (
            <video src={src} muted loop playsInline preload="metadata" style={{ display: "block", width: "100%", height: "100%", objectFit: "cover" }} />
          ) : (
            <img src={src} alt="" loading="lazy" style={{ display: "block", width: "100%", height: "100%", objectFit: "cover" }} />
          )
        ) : null}
        {edited ? <EditedChip label={tx("edited")} style={{ position: "absolute", top: 8, insetInlineStart: 8 }} /> : null}
      </button>
      <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
        <button
          type="button"
          onClick={() => openMedia({ kind, current: src, onApply: save })}
          style={{ ...SMALL_BTN, border: "1px solid #d71635", background: "#fff6f6", color: "#d71635" }}
        >
          <UploadIcon size={13} />
          {kind === "video" ? kx("changeVideo") : kx("change")}
        </button>
        {edited || canRestore ? (
          <button
            type="button"
            className={kit.outline}
            onClick={() => (edited ? c.revert([contentRef(section, slot, "*"), contentRef(section, slot, "de")]) : save(original ?? "")).catch(fail)}
            style={SMALL_BTN}
          >
            {edited ? kx("reset") : kx("useOriginal")}
          </button>
        ) : null}
      </div>
    </div>
  );
}

function useListRun(c: Content) {
  const tx = useText(TEXT);
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const run = async (changes: ContentChange[], after: () => void) => {
    if (!changes.length || busy) return;
    setBusy(true);
    try {
      await c.save(changes);
      after();
    } catch (error) {
      toast(errorText(error, tx("saveFailed")));
    } finally {
      setBusy(false);
    }
  };
  return { busy, run };
}

function ItemTools({
  c,
  section,
  list,
  compact,
  onMoved,
  onRemoved,
}: {
  c: Content;
  section: string;
  list: ListInfo;
  compact?: boolean;
  onMoved: (n: number) => void;
  onRemoved: () => void;
}) {
  const tx = useText(TEXT);
  const { busy, run } = useListRun(c);
  const edits = listEdits(c, section, list.prefix, list.fields);
  const { n } = list;
  const count = edits.count;
  if (n < 1 || n > count) return null;

  const icon = (d: string) => (
    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={d} />
    </svg>
  );

  return (
    <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap", ...(compact ? {} : { padding: 10, border: "1px solid #eef0ea", borderRadius: 10, background: "#fcfcfa" }) }}>
      <b style={{ fontSize: 11.5, fontWeight: 650, color: "#737870", marginInlineEnd: "auto" }}>{tx("itemOf", { n, count })}</b>
      <button type="button" className={kit.outline} disabled={busy || n === 1} aria-label={tx("moveUp")} title={tx("moveUp")} onClick={() => void run(edits.swap(n, n - 1), () => onMoved(n - 1))} style={{ ...SMALL_BTN, padding: "0 8px" }}>
        {icon("M12 19V5M5 12l7-7 7 7")}
      </button>
      <button type="button" className={kit.outline} disabled={busy || n === count} aria-label={tx("moveDown")} title={tx("moveDown")} onClick={() => void run(edits.swap(n, n + 1), () => onMoved(n + 1))} style={{ ...SMALL_BTN, padding: "0 8px" }}>
        {icon("M12 5v14M19 12l-7 7-7-7")}
      </button>
      <button
        type="button"
        className={kit.danger}
        disabled={busy}
        onClick={() => {
          if (window.confirm(tx("removeAsk", { n }))) void run(edits.remove(n), onRemoved);
        }}
        style={{ ...SMALL_BTN, color: "#b7122b" }}
      >
        {tx("removeItem")}
      </button>
      {compact ? null : <AddItem c={c} section={section} list={list} onAdded={onMoved} inline />}
    </div>
  );
}

function AddItem({ c, section, list, onAdded, inline }: { c: Content; section: string; list: ListInfo; onAdded?: (n: number) => void; inline?: boolean }) {
  const tx = useText(TEXT);
  const { busy, run } = useListRun(c);
  const edits = listEdits(c, section, list.prefix, list.fields);
  if (!edits.count) return null;
  return (
    <button
      type="button"
      className={kit.outline}
      disabled={busy}
      title={tx("addHint")}
      onClick={() => void run(edits.add(), () => onAdded?.(edits.count + 1))}
      style={inline ? SMALL_BTN : { ...SMALL_BTN, minHeight: 36, borderStyle: "dashed" }}
    >
      <PlusIcon />
      {tx("addItem")}
    </button>
  );
}
