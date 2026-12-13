import { LOCALES, type Locale } from "@/lib/i18n/config";

import { TEXT } from "./text";

/**
 * What the Customer messages screen works with: the API's templates and
 * categories, the drafts it writes for them, and the checks it runs before
 * writing one (the same the API's publisher runs).
 */

export type Channel = "email" | "sms" | "whatsapp";
export type Trigger = "booking_confirmed" | "day_before" | "crew_on_way" | "invoice_sent" | "invoice_overdue" | "after_service";
export type Localized = Partial<Record<Locale, string>>;

export const CHANNELS: Channel[] = ["email", "sms", "whatsapp"];
export const TRIGGERS: Trigger[] = ["booking_confirmed", "day_before", "crew_on_way", "invoice_sent", "invoice_overdue", "after_service"];
export const LANG_ORDER: Locale[] = ["de", "en", "tr", "ar"];
export const VARIABLES = ["name", "ref", "service", "date", "time", "total", "invoice", "due", "link", "bank"];

/** A template as GET /api/message-templates returns it. */
export interface Template {
  /** A built-in key ("booking_confirmed", …) or "custom:<uuid>". */
  key: string;
  isSystem: boolean;
  categoryId: string | null;
  name: Localized | null;
  trigger: Trigger;
  isEnabled: boolean;
  channels: Channel[];
  subject: Localized;
  body: Localized;
  sortOrder: number;
}

export interface Category {
  id: string;
  name: Localized;
  sortOrder: number;
  isSystem: boolean;
}

/** A message as the screen edits it: every field, drafts applied. */
export interface MessageValue {
  isEnabled: boolean;
  channels: Channel[];
  subject: Localized;
  body: Localized;
  categoryId: string | null;
  /** Custom messages only; {} for a built-in one. */
  name: Localized;
  trigger: Trigger;
  sortOrder: number;
}

export interface Message {
  /** The draft ref: the template's key, or "new:<uuid>" before the first publish. */
  ref: string;
  live: Template | null;
  isSystem: boolean;
  value: MessageValue;
  edited: boolean;
}

export interface CategoryValue {
  name: Localized;
  sortOrder: number;
}

export interface CategoryView {
  /** The draft ref: the category's id, or "new:<uuid>". */
  ref: string;
  /** What messages file under: the id, also for a category not published yet. */
  id: string;
  isSystem: boolean;
  value: CategoryValue;
  edited: boolean;
}

export type Deleted = { deleted: true };
export const isDeleted = (value: unknown): value is Deleted => Boolean(value && typeof value === "object" && "deleted" in value);

export const uuid = () =>
  typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : "10000000-1000-4000-8000-100000000000".replace(/[018]/g, (c) => (Number(c) ^ (Math.random() * 16) >> (Number(c) / 4)).toString(16));

/** A localized text in the reader's language, else German, else any. */
export function pickText(text: Localized | null | undefined, locale: Locale): string {
  if (!text) return "";
  return (text[locale] || text.de || text.en || Object.values(text).find((v) => v?.trim()) || "").trim();
}

export const valueOf = (t: Template): MessageValue => ({
  isEnabled: t.isEnabled,
  channels: t.channels,
  subject: t.subject,
  body: t.body,
  categoryId: t.categoryId,
  name: t.isSystem ? {} : (t.name ?? {}),
  trigger: t.trigger,
  sortOrder: t.sortOrder,
});

/** A stored draft (possibly from an older screen) as a full value. */
export function fromDraft(draft: Partial<MessageValue>, live: Template | null): MessageValue {
  return {
    isEnabled: draft.isEnabled ?? live?.isEnabled ?? false,
    channels: draft.channels ?? live?.channels ?? ["email"],
    subject: draft.subject ?? live?.subject ?? {},
    body: draft.body ?? live?.body ?? {},
    categoryId: draft.categoryId !== undefined ? draft.categoryId : (live?.categoryId ?? null),
    name: live?.isSystem ? {} : (draft.name ?? live?.name ?? {}),
    // A built-in message's trigger is fixed.
    trigger: live?.isSystem ? live.trigger : (draft.trigger ?? live?.trigger ?? "booking_confirmed"),
    sortOrder: draft.sortOrder ?? live?.sortOrder ?? 0,
  };
}

/** What the draft stores: a built-in message has no name or trigger of its own. */
export function toWire(value: MessageValue, isSystem: boolean) {
  const base = { isEnabled: value.isEnabled, channels: value.channels, subject: value.subject, body: value.body, categoryId: value.categoryId };
  return isSystem ? base : { ...base, name: value.name, trigger: value.trigger, sortOrder: value.sortOrder };
}

const texts = (text: Localized) => LOCALES.map((l) => (text[l] ?? "").trim());

export const sameMessage = (a: MessageValue, b: MessageValue) =>
  JSON.stringify([a.isEnabled, [...a.channels].sort(), texts(a.subject), texts(a.body), a.categoryId, texts(a.name), a.trigger, a.sortOrder]) ===
  JSON.stringify([b.isEnabled, [...b.channels].sort(), texts(b.subject), texts(b.body), b.categoryId, texts(b.name), b.trigger, b.sortOrder]);

export const sameCategory = (a: CategoryValue, b: CategoryValue) => JSON.stringify([texts(a.name), a.sortOrder]) === JSON.stringify([texts(b.name), b.sortOrder]);

export type Problem = "errChannel" | "errName" | "errBody" | "errSubject";

/** Why a message cannot be saved as it is (the publisher's own rules). */
export function problemsOf(value: MessageValue, isSystem: boolean): Partial<Record<"channels" | "name" | "body" | "subject", Problem>> {
  const out: Partial<Record<"channels" | "name" | "body" | "subject", Problem>> = {};
  if (!value.channels.length) out.channels = "errChannel";
  if (isSystem) return out;
  if (!value.name.de?.trim()) out.name = "errName";
  if (!value.body.de?.trim()) out.body = "errBody";
  if (value.channels.includes("email") && !value.subject.de?.trim()) out.subject = "errSubject";
  return out;
}

/** All four languages of one of the screen's words, as a stored text. */
export const allLanguages = (key: keyof typeof TEXT): Localized => ({ ...TEXT[key] });

/** The built-in messages' titles in the dashboard's words; "t_<key>". */
export const builtinTitleKey = (key: string) => (`t_${key}` in TEXT ? (`t_${key}` as keyof typeof TEXT) : null);
