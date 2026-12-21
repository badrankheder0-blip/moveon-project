"use client";

import { useMutation, useQuery } from "@tanstack/react-query";
import { useCallback, useMemo, useRef, useState, type CSSProperties } from "react";

import { AdminShell, useToast } from "@/app/components/admin/AdminShell";
import { useDrafts } from "@/lib/admin/drafts";
import { useText } from "@/lib/admin/text";
import { ApiError, useApi } from "@/lib/api";
import { LOCALE_META, type Locale } from "@/lib/i18n/config";
import { useI18n } from "@/lib/i18n/provider";

import { Editor, card, eyebrow } from "./Editor";
import {
  CHANNELS,
  LANG_ORDER,
  allLanguages,
  builtinTitleKey,
  fromDraft,
  isDeleted,
  pickText,
  sameCategory,
  sameMessage,
  toWire,
  uuid,
  valueOf,
  type Category,
  type CategoryValue,
  type CategoryView,
  type Deleted,
  type Message,
  type MessageValue,
  type Template,
} from "./model";
import { TEXT, type Tx } from "./text";

/**
 * Customer messages: the automatic messages, grouped by category, each with
 * an on/off switch and its channels; what was sent recently; and the editor —
 * language, channels, subject, message with insertable variables, a live
 * preview and "Send test".
 *
 * Besides the six built-in messages the office can create its own categories
 * and write its own messages in them, each sent on one of the same triggers.
 *
 * Everything here is website configuration: every edit is a draft (domains
 * "messages" and "message-categories") that "Save & publish" makes live. What
 * goes out to customers is always the published text.
 */

interface LogRow {
  id: string;
  templateKey: string;
  customerName: string | null;
  channel: string;
  recipient: string;
  status: "sent" | "failed" | "test";
  sentAt: string;
}

type Drafts = ReturnType<typeof useDrafts>;

/**
 * Draft writes with the value shown at once: what the screen shows while the
 * write is on its way, and the newest value to build the next edit on (so
 * blurring the subject and then flipping the switch cannot let the second
 * draft overwrite the first). `null` = the draft is being dropped.
 */
function useDraftWriter<V>(onError: (error: unknown) => void) {
  const [local, setLocal] = useState<Record<string, V | null>>({});
  const latest = useRef<Record<string, V | null>>({});

  const write = useCallback(
    async (ref: string, shown: V | null, send: () => Promise<void>) => {
      latest.current[ref] = shown;
      setLocal((current) => ({ ...current, [ref]: shown }));
      try {
        await send();
      } catch (error) {
        onError(error);
      } finally {
        // The drafts have been re-read by now; nothing newer is waiting.
        if (latest.current[ref] === shown) {
          delete latest.current[ref];
          setLocal((current) => {
            const next = { ...current };
            delete next[ref];
            return next;
          });
        }
      }
    },
    [onError],
  );

  return { local, latest, write };
}

/** The draft for a ref: the one being written, else the stored one. */
function draftOf<V>(ref: string, local: Record<string, V | null>, drafts: Drafts["drafts"]): V | Deleted | null | undefined {
  if (ref in local) return local[ref];
  return drafts.get(ref) as V | Deleted | undefined;
}

export default function CustomerMessagesPage() {
  const { sdk } = useApi();
  const { locale } = useI18n();
  const tx = useText(TEXT);
  const toast = useToast();
  const messageDrafts = useDrafts("messages");
  const categoryDrafts = useDrafts("message-categories");
  const rtl = LOCALE_META[locale].dir === "rtl";
  const [selected, setSelected] = useState<string | null>(null);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [lang, setLang] = useState<Locale>("de");

  const onError = useCallback(
    (error: unknown) => toast(error instanceof ApiError && error.message ? error.message : tx("saveFailed")),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [toast, locale],
  );
  const messageWriter = useDraftWriter<MessageValue | Deleted>(onError);
  const categoryWriter = useDraftWriter<CategoryValue | Deleted>(onError);

  const data = useQuery({
    queryKey: ["admin", "message-templates"],
    queryFn: () => sdk.http.get<{ categories: Category[]; templates: Template[] }>("/api/message-templates"),
  });
  const log = useQuery({
    queryKey: ["admin", "message-templates", "log"],
    queryFn: () => sdk.http.get<{ log: LogRow[] }>("/api/message-templates/log", { limit: 6 }),
    refetchInterval: 30_000,
  });

  // ── Categories, drafts applied ──
  const categories = useMemo<CategoryView[]>(() => {
    const live = data.data?.categories ?? [];
    const byId = new Map(live.map((c) => [c.id, c]));
    const refs = [
      ...new Set([
        ...live.map((c) => c.id),
        ...[...categoryDrafts.drafts.keys()].filter((ref) => ref.startsWith("new:")),
        ...Object.keys(categoryWriter.local).filter((ref) => ref.startsWith("new:")),
      ]),
    ];
    const out: CategoryView[] = [];
    for (const ref of refs) {
      const draft = draftOf(ref, categoryWriter.local, categoryDrafts.drafts);
      if (isDeleted(draft)) continue;
      const base = byId.get(ref);
      const value = draft ?? (base ? { name: base.name, sortOrder: base.sortOrder } : null);
      if (!value) continue;
      out.push({ ref, id: ref.startsWith("new:") ? ref.slice(4) : ref, isSystem: base?.isSystem ?? false, value, edited: draft != null });
    }
    return out.sort((a, b) => a.value.sortOrder - b.value.sortOrder || a.ref.localeCompare(b.ref));
  }, [data.data, categoryDrafts.drafts, categoryWriter.local]);

  // ── Messages, drafts applied ──
  const messages = useMemo<Message[]>(() => {
    const live = data.data?.templates ?? [];
    const byKey = new Map(live.map((t) => [t.key, t]));
    const refs = [
      ...new Set([
        ...live.map((t) => t.key),
        ...[...messageDrafts.drafts.keys()].filter((ref) => ref.startsWith("new:")),
        ...Object.keys(messageWriter.local).filter((ref) => ref.startsWith("new:")),
      ]),
    ];
    const out: Message[] = [];
    for (const ref of refs) {
      const draft = draftOf(ref, messageWriter.local, messageDrafts.drafts);
      if (isDeleted(draft)) continue;
      const base = byKey.get(ref) ?? null;
      if (!draft && !base) continue;
      out.push({
        ref,
        live: base,
        isSystem: base?.isSystem ?? false,
        value: draft ? fromDraft(draft, base) : valueOf(base!),
        edited: draft != null,
      });
    }
    return out;
  }, [data.data, messageDrafts.drafts, messageWriter.local]);

  const groups = useMemo(() => {
    const order = (a: Message, b: Message) =>
      Number(b.isSystem) - Number(a.isSystem) || a.value.sortOrder - b.value.sortOrder || a.ref.localeCompare(b.ref);
    const ids = new Set(categories.map((c) => c.id));
    return {
      filed: categories.map((category) => ({ category, items: messages.filter((m) => m.value.categoryId === category.id).sort(order) })),
      loose: messages.filter((m) => !m.value.categoryId || !ids.has(m.value.categoryId)).sort(order),
    };
  }, [categories, messages]);

  // A message published since it was selected changes its ref from
  // "new:<uuid>" to "custom:<uuid>"; the selection follows it.
  const current =
    messages.find((m) => m.ref === selected) ??
    (selected?.startsWith("new:") ? messages.find((m) => m.ref === `custom:${selected.slice(4)}`) : undefined) ??
    [...groups.filed.flatMap((g) => g.items), ...groups.loose][0];

  const titleOf = (m: { ref: string; isSystem: boolean; value: MessageValue }) => {
    const builtin = m.isSystem ? builtinTitleKey(m.ref) : null;
    return builtin ? tx(builtin) : pickText(m.value.name, locale) || tx("newMessageName");
  };

  // ── Writing ──

  /** Drafts the message, or drops the draft when it is back to what is live. */
  function writeMessage(message: Message, next: MessageValue) {
    const { ref, live } = message;
    void messageWriter.write(ref, next, async () => {
      if (live && sameMessage(next, valueOf(live))) await messageDrafts.revert(ref);
      else await messageDrafts.set(ref, toWire(next, message.isSystem));
    });
  }

  const edit = (message: Message, change: (v: MessageValue) => MessageValue) => {
    const pending = messageWriter.latest.current[message.ref];
    const base = pending && !isDeleted(pending) ? pending : message.value;
    writeMessage(message, change(base));
  };

  function newMessage(categoryId: string | null) {
    const ref = `new:${uuid()}`;
    const value: MessageValue = {
      // Off until the office has written it and switches it on.
      isEnabled: false,
      channels: ["email"],
      subject: allLanguages("newSubject"),
      body: allLanguages("newBody"),
      categoryId,
      name: allLanguages("newMessageName"),
      trigger: "booking_confirmed",
      sortOrder: Math.max(0, ...messages.filter((m) => !m.isSystem).map((m) => m.value.sortOrder)) + 1,
    };
    void messageWriter.write(ref, value, () => messageDrafts.set(ref, toWire(value, false)));
    setSelected(ref);
  }

  function deleteMessage(message: Message) {
    if (message.isSystem) return;
    if (!window.confirm(tx("deleteMessageAsk", { name: titleOf(message) }))) return;
    setSelected(null);
    if (message.ref.startsWith("new:")) void messageWriter.write(message.ref, { deleted: true }, () => messageDrafts.revert(message.ref));
    else void messageWriter.write(message.ref, { deleted: true }, () => messageDrafts.set(message.ref, { deleted: true }));
  }

  function writeCategory(category: CategoryView, next: CategoryValue) {
    const live = data.data?.categories.find((c) => c.id === category.ref);
    void categoryWriter.write(category.ref, next, async () => {
      if (live && sameCategory(next, { name: live.name, sortOrder: live.sortOrder })) await categoryDrafts.revert(category.ref);
      else await categoryDrafts.set(category.ref, next);
    });
  }

  function newCategory() {
    const ref = `new:${uuid()}`;
    const value: CategoryValue = { name: allLanguages("newCategoryName"), sortOrder: Math.max(0, ...categories.map((c) => c.value.sortOrder)) + 1 };
    void categoryWriter.write(ref, value, () => categoryDrafts.set(ref, value));
    setRenaming(ref);
  }

  function deleteCategory(category: CategoryView) {
    if (category.isSystem) return;
    if (!window.confirm(tx("deleteCategoryAsk", { name: pickText(category.value.name, locale) }))) return;
    if (renaming === category.ref) setRenaming(null);
    if (category.ref.startsWith("new:")) void categoryWriter.write(category.ref, { deleted: true }, () => categoryDrafts.revert(category.ref));
    else void categoryWriter.write(category.ref, { deleted: true }, () => categoryDrafts.set(category.ref, { deleted: true }));
  }

  const test = useMutation({
    mutationFn: (input: { key: string; value: MessageValue }) =>
      sdk.http.post<{ ok: boolean; to: string }>("/api/message-templates/test", { key: input.key, locale: lang, template: { subject: input.value.subject, body: input.value.body } }),
    onSuccess: (result) => {
      toast(tx("testSent", { email: result.to }));
      void log.refetch();
    },
    onError: () => toast(tx("testFailed")),
  });

  const ago = (iso: string) => {
    const minutes = Math.max(1, Math.round((Date.now() - new Date(iso).getTime()) / 60000));
    return minutes < 60 ? tx("ago_m", { n: minutes }) : minutes < 1440 ? tx("ago_h", { n: Math.round(minutes / 60) }) : tx("ago_d", { n: Math.round(minutes / 1440) });
  };

  const logTitle = (key: string) => {
    const known = LEGACY_KEYS[key] ?? key;
    const builtin = builtinTitleKey(known);
    if (builtin) return tx(builtin);
    const template = data.data?.templates.find((t) => t.key === key);
    return template ? pickText(template.name, locale) || key : key;
  };

  const row = (m: Message) => {
    const on = current?.ref === m.ref;
    const title = titleOf(m);
    return (
      // The row opens the message, the switch turns it on or off: two
      // separate controls side by side, not a switch inside a "button" row.
      <div
        key={m.ref}
        style={{ display: "flex", alignItems: "center", gap: 12, padding: 12, border: `1px solid ${on ? "#d71635" : "#eef0ea"}`, borderRadius: 8, background: on ? "#fff6f6" : "#ffffff" }}
      >
        <button
          type="button"
          aria-pressed={on}
          onClick={() => setSelected(m.ref)}
          style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 3, padding: 0, border: 0, background: "transparent", textAlign: "start", color: m.value.isEnabled ? "#252b28" : "#686c65", cursor: "pointer" }}
        >
          <b style={{ fontSize: 13, fontWeight: 600, display: "flex", alignItems: "center", gap: 7, minWidth: 0 }}>
            <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{title}</span>
            {!m.isSystem ? <span style={{ flex: "none", padding: "0 6px", borderRadius: 4, background: "#eef3ff", color: "#3a4d8f", fontSize: 10, fontWeight: 600 }}>{tx("custom")}</span> : null}
            {m.edited ? <i title={tx("edited")} style={{ display: "block", flex: "none", width: 7, height: 7, borderRadius: "50%", background: "#ffcb08" }} /> : null}
          </b>
          <small style={{ fontSize: 11.5, color: "#686c65" }}>{tx(`w_${m.value.trigger}`)}</small>
          <span style={{ display: "flex", gap: 4, flexWrap: "wrap", marginTop: 2 }}>
            {CHANNELS.filter((c) => m.value.channels.includes(c)).map((c) => (
              <span key={c} style={{ padding: "1px 7px", borderRadius: 4, background: "#f1f3f5", color: "#4a514d", fontSize: 10.5, fontWeight: 600 }}>
                {tx(`ch_${c}`)}
              </span>
            ))}
          </span>
        </button>
        <button
          type="button"
          role="switch"
          aria-checked={m.value.isEnabled}
          aria-label={title}
          onClick={(event) => {
            event.stopPropagation();
            edit(m, (v) => ({ ...v, isEnabled: !v.isEnabled }));
          }}
          style={{ border: 0, background: "transparent", padding: 4, flex: "none" }}
        >
          <span dir="ltr" style={{ width: 36, height: 21, borderRadius: 11, background: m.value.isEnabled ? "#d71635" : "#cfd3cb", display: "flex", justifyContent: m.value.isEnabled ? "flex-end" : "flex-start", padding: 2, transition: "background .2s" }}>
            <span style={{ width: 17, height: 17, borderRadius: "50%", background: "#ffffff", boxShadow: "0 1px 2px #00000033" }} />
          </span>
        </button>
      </div>
    );
  };

  const loading = data.isLoading;

  return (
    <AdminShell view="messages">
      <section style={{ display: "flex", flexDirection: "column", gap: 18 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-end", gap: 12, flexWrap: "wrap" }}>
          <div style={{ maxWidth: 640 }}>
            <h1 style={{ fontSize: 30, fontWeight: 600, letterSpacing: rtl ? 0 : "-0.9px", lineHeight: 1.2 }}>{tx("title")}</h1>
            <p style={{ color: "#686c65", fontSize: 13, marginTop: 6, textWrap: "pretty" } as CSSProperties}>{tx("sub")}</p>
          </div>
          <button type="button" className="a-btn is-line" disabled={loading} onClick={newCategory} style={{ minHeight: 38, borderRadius: 6, fontSize: 12.5 }}>
            {tx("newCategory")}
          </button>
        </div>
        <div style={{ display: "flex", gap: 10, alignItems: "flex-start", padding: "12px 14px", border: "1px solid #e3e5de", borderRadius: 10, background: "#ffffff", fontSize: 12.5, color: "#4a514d", lineHeight: 1.5 }}>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#686c65" strokeWidth="2" strokeLinecap="round" style={{ flex: "none", marginTop: 1 }} aria-hidden="true">
            <circle cx="12" cy="12" r="9" />
            <path d="M12 8h.01M11 12h1v5h1" />
          </svg>
          {tx("note")}
        </div>

        {data.isError ? <div role="alert" className="a-note is-error">{tx("loadFailed")}</div> : null}

        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 320px), 1fr))", gap: 16, alignItems: "start" }}>
          <div style={{ display: "flex", flexDirection: "column", gap: 16, minWidth: 0 }}>
            {loading ? (
              <div style={{ ...card, padding: 8, display: "flex", flexDirection: "column", gap: 6 }}>
                {[0, 1, 2, 3, 4, 5].map((i) => (
                  <div key={i} className="a-skel" style={{ height: 78, borderRadius: 8 }} />
                ))}
              </div>
            ) : null}

            {groups.filed.map(({ category, items }) => (
              <div key={category.ref} style={{ ...card, padding: 8, display: "flex", flexDirection: "column", gap: 6 }}>
                <CategoryHeader
                  category={category}
                  count={items.length}
                  renaming={renaming === category.ref}
                  locale={locale}
                  tx={tx}
                  onRename={() => setRenaming(renaming === category.ref ? null : category.ref)}
                  onChange={(next) => writeCategory(category, next)}
                  onDelete={() => deleteCategory(category)}
                  onNewMessage={() => newMessage(category.id)}
                />
                {items.map(row)}
                {!items.length ? <p style={{ fontSize: 12, color: "#686c65", padding: "4px 8px 8px" }}>{tx("emptyCategory")}</p> : null}
              </div>
            ))}

            {groups.loose.length ? (
              <div style={{ ...card, padding: 8, display: "flex", flexDirection: "column", gap: 6 }}>
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, padding: "6px 6px 2px" }}>
                  <b style={eyebrow}>{tx("uncategorised").toUpperCase()}</b>
                  <button type="button" className="a-btn is-line" onClick={() => newMessage(null)} style={{ minHeight: 30, borderRadius: 6, fontSize: 11.5 }}>
                    {tx("newMessage")}
                  </button>
                </div>
                {groups.loose.map(row)}
              </div>
            ) : null}

            <div style={{ ...card, padding: "14px 18px", display: "flex", flexDirection: "column", gap: 10 }}>
              <b style={eyebrow}>{tx("log")}</b>
              {(log.data?.log ?? []).map((entry) => (
                <div key={entry.id} style={{ display: "flex", alignItems: "center", gap: 10, fontSize: 12.5 }}>
                  <span style={{ width: 7, height: 7, borderRadius: "50%", background: entry.status === "sent" ? "#3f705a" : entry.status === "test" ? "#686c65" : "#d71635", flex: "none" }} />
                  <span style={{ flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                    <b style={{ fontWeight: 600 }}>{logTitle(entry.templateKey)}</b> · {entry.customerName ?? entry.recipient}
                  </span>
                  <small style={{ color: "#686c65", fontSize: 11, whiteSpace: "nowrap" }}>
                    {`ch_${entry.channel}` in TEXT ? tx(`ch_${entry.channel}` as keyof typeof TEXT) : entry.channel}
                    {entry.status !== "sent" ? ` · ${tx(entry.status === "test" ? "st_test" : "st_failed")}` : ""} · {ago(entry.sentAt)}
                  </small>
                </div>
              ))}
              {log.data && log.data.log.length === 0 ? <p style={{ fontSize: 12.5, color: "#686c65" }}>{tx("logEmpty")}</p> : null}
            </div>
          </div>

          {current ? (
            <Editor
              key={current.ref}
              message={current}
              title={titleOf(current)}
              categories={categories}
              uiLocale={locale}
              lang={lang}
              setLang={setLang}
              tx={tx}
              testing={test.isPending}
              onEdit={(change) => edit(current, change)}
              onTest={(value) => {
                if (current.ref.startsWith("new:")) toast(tx("testAfterPublish"));
                else if (!value.channels.includes("email")) toast(tx("testNoEmail"));
                else test.mutate({ key: current.ref, value });
              }}
              onDelete={() => deleteMessage(current)}
            />
          ) : (
            <div style={{ ...card, padding: "18px 20px" }}>
              <div className="a-skel" style={{ height: 320 }} />
            </div>
          )}
        </div>
      </section>
    </AdminShell>
  );
}

/** The prototype's short keys, which early log rows were written with. */
const LEGACY_KEYS: Record<string, string> = { confirm: "booking_confirmed", remind: "reminder", onway: "crew_on_way", invoice: "invoice_sent", payrem: "payment_reminder", review: "review_request" };

/** A category's title row: its name, "+ New message", rename (four languages) and delete. */
function CategoryHeader({
  category,
  count,
  renaming,
  locale,
  tx,
  onRename,
  onChange,
  onDelete,
  onNewMessage,
}: {
  category: CategoryView;
  count: number;
  renaming: boolean;
  locale: Locale;
  tx: Tx;
  onRename: () => void;
  onChange: (next: CategoryValue) => void;
  onDelete: () => void;
  onNewMessage: () => void;
}) {
  const [names, setNames] = useState(category.value.name);
  const [error, setError] = useState(false);

  const commit = (l: Locale, text: string) => {
    if (l === "de" && !text.trim()) {
      setError(true);
      return;
    }
    if (l === "de") setError(false);
    if ((category.value.name[l] ?? "") === text) return;
    onChange({ ...category.value, name: { ...category.value.name, [l]: text } });
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 8, padding: "6px 6px 2px" }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}>
        <b style={{ ...eyebrow, display: "flex", alignItems: "center", gap: 7 }}>
          {pickText(category.value.name, locale).toUpperCase()}
          <span style={{ fontWeight: 500, color: "#686c65" }}>· {count}</span>
          {category.edited ? <i title={tx("edited")} style={{ display: "block", width: 7, height: 7, borderRadius: "50%", background: "#ffcb08" }} /> : null}
        </b>
        <span style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
          <button type="button" className="a-btn is-line" onClick={onNewMessage} style={{ minHeight: 30, borderRadius: 6, fontSize: 11.5 }}>
            {tx("newMessage")}
          </button>
          <button
            type="button"
            className="a-btn is-line"
            aria-expanded={renaming}
            onClick={() => {
              setNames(category.value.name);
              setError(false);
              onRename();
            }}
            style={{ minHeight: 30, borderRadius: 6, fontSize: 11.5, color: "#4a514d" }}
          >
            {renaming ? tx("done") : tx("rename")}
          </button>
          {!category.isSystem ? (
            <button type="button" className="a-btn is-line" onClick={onDelete} style={{ minHeight: 30, borderRadius: 6, fontSize: 11.5, color: "#b7122b" }}>
              {tx("delete")}
            </button>
          ) : null}
        </span>
      </div>
      {renaming ? (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 150px), 1fr))", gap: 8, padding: "4px 0 6px" }}>
          {LANG_ORDER.map((l) => (
            <label key={l} style={{ display: "flex", flexDirection: "column", gap: 4, fontSize: 11, color: "#686c65" }}>
              {tx("categoryName")} · {LOCALE_META[l].label}
              <input
                dir={LOCALE_META[l].dir}
                lang={l}
                value={names[l] ?? ""}
                maxLength={120}
                aria-invalid={l === "de" && error}
                onChange={(event) => setNames((current) => ({ ...current, [l]: event.target.value }))}
                onBlur={(event) => commit(l, event.target.value)}
                style={{ height: 36, padding: "0 10px", border: `1px solid ${l === "de" && error ? "#d71635" : "#cfd3cb"}`, borderRadius: 6, background: "#ffffff", fontSize: 12.5, color: "#252b28" }}
              />
              {l === "de" && error ? <span style={{ fontSize: 11, color: "#b7122b", fontWeight: 600 }}>{tx("errName")}</span> : null}
            </label>
          ))}
        </div>
      ) : null}
    </div>
  );
}
