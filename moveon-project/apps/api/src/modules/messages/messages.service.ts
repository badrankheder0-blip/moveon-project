import { env } from "@mon/config";
import { formatArrivalWindow, type Locale, SERVICE_LABELS, toLocale } from "@mon/core";
import { db, schema } from "@mon/db";
import type { Localized } from "@mon/db/schema";
import { and, asc, desc, eq, gte, inArray, isNull, lte, sql } from "drizzle-orm";

import { logger } from "../../lib/logger.js";
import { dispatchDueNotifications } from "../notifications/notifications.service.js";
import { sendFreeformMail } from "./freeform-mail.js";
import {
  CHANNELS,
  SYSTEM_CATEGORY_DEFAULTS,
  TEMPLATE_DEFAULTS,
  TEMPLATE_KEYS,
  isTemplateKey,
  isTrigger,
  type Channel,
  type Trigger,
} from "./messages.defaults.js";
import { greetingName } from "../../lib/names.js";
import { bankDetailsFor, bankDetailsText } from "../orders/payment-details.js";
import { getBundle } from "../orders/order-bundles.js";

const { messageTemplates, messageCategories, messageLog, orders, invoices, reviews } = schema;

export interface Template {
  /** A built-in key ("booking_confirmed", …) or "custom:<uuid>". */
  key: string;
  isSystem: boolean;
  categoryId: string | null;
  /** The title of a message the office wrote; null for the built-in ones. */
  name: Localized | null;
  trigger: Trigger;
  isEnabled: boolean;
  channels: Channel[];
  subject: Localized;
  body: Localized;
  sortOrder: number;
  updatedAt: Date | null;
}

export interface Category {
  id: string;
  name: Localized;
  sortOrder: number;
  isSystem: boolean;
  updatedAt: Date;
}

const isKey = isTemplateKey;

const onlyChannels = (channels: string[]): Channel[] => channels.filter((c): c is Channel => (CHANNELS as readonly string[]).includes(c));

/**
 * Every template: the six built-in ones first, in their order, then the ones
 * the office wrote. The built-in rows are written the first time anyone asks
 * and none exist yet, so a fresh database starts with the prototype's texts
 * rather than six empty messages.
 */
export async function getTemplates(): Promise<Template[]> {
  let rows = await db.select().from(messageTemplates);
  const missing = TEMPLATE_KEYS.filter((key) => !rows.some((row) => row.key === key));

  if (missing.length) {
    await db
      .insert(messageTemplates)
      .values(missing.map((key) => ({ key, ...TEMPLATE_DEFAULTS[key] })))
      .onConflictDoNothing();
    rows = await db.select().from(messageTemplates);
  }

  const templates = rows.map((row): Template => {
    const system = isTemplateKey(row.key);
    const fallback = system ? TEMPLATE_DEFAULTS[row.key as keyof typeof TEMPLATE_DEFAULTS] : null;
    return {
      key: row.key,
      isSystem: system,
      categoryId: row.categoryId ?? null,
      name: system ? null : (row.name ?? null),
      // A built-in message's trigger is fixed; a custom one with a trigger this
      // code does not know waits on the one that never fires.
      trigger: fallback ? fallback.trigger : isTrigger(row.trigger) ? row.trigger : "crew_on_way",
      isEnabled: row.isEnabled,
      channels: onlyChannels(row.channels ?? fallback?.channels ?? []),
      subject: row.subject ?? fallback?.subject ?? {},
      body: row.body ?? fallback?.body ?? {},
      sortOrder: fallback ? fallback.sortOrder : row.sortOrder,
      updatedAt: row.updatedAt ?? null,
    };
  });

  return templates.sort((a, b) => {
    if (a.isSystem !== b.isSystem) return a.isSystem ? -1 : 1;
    if (a.sortOrder !== b.sortOrder) return a.sortOrder - b.sortOrder;
    return (a.updatedAt?.getTime() ?? 0) - (b.updatedAt?.getTime() ?? 0);
  });
}

/** The categories, in their order. The four built-in ones are always there. */
export async function getCategories(): Promise<Category[]> {
  let rows = await db.select().from(messageCategories).orderBy(asc(messageCategories.sortOrder), asc(messageCategories.createdAt));
  const missing = SYSTEM_CATEGORY_DEFAULTS.filter((cat) => !rows.some((row) => row.id === cat.id));
  if (missing.length) {
    await db
      .insert(messageCategories)
      .values(missing.map((cat) => ({ ...cat, isSystem: true })))
      .onConflictDoNothing();
    rows = await db.select().from(messageCategories).orderBy(asc(messageCategories.sortOrder), asc(messageCategories.createdAt));
  }
  return rows.map((row) => ({ id: row.id, name: row.name, sortOrder: row.sortOrder, isSystem: row.isSystem, updatedAt: row.updatedAt }));
}

// ── Rendering ────────────────────────────────────────────────────────────

const SERVICE_NAMES: Record<string, Record<Locale, string>> = SERVICE_LABELS;

const INTL: Record<Locale, string> = { de: "de-DE", en: "en-GB", tr: "tr-TR", ar: "ar-u-nu-latn" };

/** A localized text in the reader's language, else German, else any. */
export function pick(text: Localized | null | undefined, locale: Locale): string {
  if (!text) return "";
  return (text[locale] || text.de || text.en || Object.values(text).find((v) => v?.trim()) || "").trim();
}

/** "To be agreed", for a day not set yet. */
const DATE_LATER: Record<Locale, string> = { de: "nach Absprache", en: "to be agreed", ar: "يُحدَّد لاحقاً", tr: "daha sonra belirlenecek" };

export function fillVariables(text: string, vars: Record<string, string>): string {
  // A booking whose day is still to be agreed: a short line that only names
  // the day ("Termin: {date}, {time}") is left out rather than sent as
  // "Termin: , ." — the customer is told the day when the office sets it. A
  // longer line (a whole paragraph, a subject) keeps its text and says the day
  // is still to be agreed.
  const undated = "date" in vars && vars.date === "";
  const dateOnly = (line: string) => line.replace(/\{\w+\}/g, "").replace(/[\s.,:;–-]/g, "").length <= 40;
  const source = undated
    ? text
        .split("\n")
        .filter((line) => !/\{(date|time)\}/.test(line) || (text.includes("\n") && !dateOnly(line)) || !text.includes("\n"))
        .map((line) => line.replace(/\s*\{time\}/g, "").replace(/\{date\}/g, vars.dateLater ?? ""))
        .join("\n")
    : text;
  return source.replace(/\{(\w+)\}/g, (match, name: string) => (name in vars ? vars[name]! : match));
}

function formatMoney(value: string | number, locale: Locale): string {
  const n = typeof value === "string" ? Number.parseFloat(value) : value;
  return new Intl.NumberFormat(INTL[locale], { style: "currency", currency: "EUR" }).format(Number.isFinite(n) ? n : 0);
}

function formatDay(day: string | null | undefined, locale: Locale, long: boolean): string {
  if (!day) return "";
  const date = new Date(`${day}T12:00:00Z`);
  if (Number.isNaN(date.getTime())) return day;
  // The long form names the year when it is not this year ("Donnerstag, 7. Januar 2027").
  const otherYear = date.getUTCFullYear() !== new Date().getUTCFullYear();
  return date.toLocaleDateString(INTL[locale], long ? { weekday: "long", day: "numeric", month: "long", ...(otherYear ? { year: "numeric" } : {}), timeZone: "UTC" } : { day: "2-digit", month: "2-digit", year: "numeric", timeZone: "UTC" });
}

const web = (path: string) => `${env.WEB_ORIGIN.replace(/\/+$/, "")}${path}`;

/**
 * The values a template's {variables} are filled with, for one order. What
 * they mean follows the trigger, not the message: every message sent when an
 * invoice goes out or falls overdue quotes the invoice's total, every one sent
 * after the service links to the review.
 */
async function variablesFor(trigger: Trigger, orderId: string, locale: Locale, invoiceId?: string) {
  const [order] = await db.select().from(orders).where(eq(orders.id, orderId)).limit(1);
  if (!order) return null;

  const [invoice] = await db
    .select({ number: invoices.number, dueDate: invoices.dueDate, totalGross: invoices.totalGross })
    .from(invoices)
    .where(invoiceId ? and(eq(invoices.id, invoiceId), eq(invoices.orderId, orderId)) : eq(invoices.orderId, orderId))
    .orderBy(desc(invoices.createdAt))
    .limit(1);

  const usesInvoice = trigger === "invoice_sent" || trigger === "invoice_overdue";
  const vars: Record<string, string> = {
    // "Hallo {name}": the first name, as the greeting reads.
    name: greetingName(order.contactFirstName, order.contactName),
    firstName: greetingName(order.contactFirstName, order.contactName),
    lastName: order.contactLastName ?? "",
    fullName: order.contactName,
    ref: order.reference,
    service: SERVICE_NAMES[order.serviceType]?.[locale] ?? order.serviceType,
    date: formatDay(order.scheduledDate, locale, true),
    dateLater: DATE_LATER[locale],
    // The two-hour arrival window the customer booked ("08:00–10:00"), as every other email writes it.
    time: order.scheduledDate && order.scheduledTime ? formatArrivalWindow(order.scheduledTime) : "",
    total: formatMoney(usesInvoice && invoice ? invoice.totalGross : order.totalGross, locale),
    invoice: invoice?.number ?? "",
    due: formatDay(invoice?.dueDate, locale, false),
    // The booking in the customer's account; a review is left on its page.
    link: web(`/${locale}/konto/auftraege/${order.id}${trigger === "after_service" ? "#review" : ""}`),
    // Where to transfer the money, for a customer paying by transfer; empty
    // otherwise. A service booked with others is paid under the booking's one
    // reference, together with them.
    bank: bankDetailsText(await bankDetailsFor(
      order.bundleId ? { ...order, reference: (await getBundle(order.bundleId))?.reference ?? order.reference } : order,
      locale,
    )),
  };

  return { order, vars };
}

/** Sample values for "Send test" and the editor's preview. */
export function sampleVariables(locale: Locale): Record<string, string> {
  const day = new Date(Date.now() + 3 * 864e5).toISOString().slice(0, 10);
  const due = new Date(Date.now() + 14 * 864e5).toISOString().slice(0, 10);
  return {
    name: "Lena",
    ref: "MON-2026-48213",
    service: SERVICE_NAMES.moving![locale],
    date: formatDay(day, locale, true),
    time: "09:00–11:00",
    total: formatMoney(1240, locale),
    invoice: "RE-2026-0042",
    due: formatDay(due, locale, false),
    link: web(`/${locale}/konto`),
    bank: "IBAN: DE89 3704 0044 0532 0130 00",
  };
}

// ── Sending ──────────────────────────────────────────────────────────────

export interface SendResult {
  sent: number;
  failed: number;
  skipped?: "disabled" | "no-order" | "already-sent" | "no-email-channel" | "not-found" | "error";
}

interface SendOptions {
  invoiceId?: string | undefined;
  onlyOnce?: boolean | undefined;
}

/**
 * Adds the bank details to a confirmation text that does not place {bank}
 * itself: before a short closing line ("Ihr m.on Team"), else at the end.
 */
export function withBankDetails(body: string, bank: string): string {
  const paragraphs = body.trimEnd().split(/\n\s*\n/);
  const last = paragraphs[paragraphs.length - 1] ?? "";
  const signature = paragraphs.length > 1 && !last.includes("\n") && last.trim().length <= 60;
  return signature
    ? [...paragraphs.slice(0, -1), bank, last].join("\n\n")
    : `${body.trimEnd()}\n\n${bank}`;
}

/** One template, already loaded, to one order. Never throws. */
async function sendLoaded(template: Template, orderId: string, options: SendOptions): Promise<SendResult> {
  const key = template.key;
  try {
    if (options.onlyOnce) {
      const [done] = await db
        .select({ id: messageLog.id })
        .from(messageLog)
        .where(and(eq(messageLog.templateKey, key), eq(messageLog.orderId, orderId), inArray(messageLog.status, ["sent", "failed"])))
        .limit(1);
      if (done) return { sent: 0, failed: 0, skipped: "already-sent" };
    }

    if (!template.isEnabled) return { sent: 0, failed: 0, skipped: "disabled" };
    if (!template.channels.includes("email")) return { sent: 0, failed: 0, skipped: "no-email-channel" };

    const [row] = await db.select({ locale: orders.locale }).from(orders).where(eq(orders.id, orderId)).limit(1);
    if (!row) return { sent: 0, failed: 0, skipped: "no-order" };
    const locale = toLocale(row.locale);
    const data = await variablesFor(template.trigger, orderId, locale, options.invoiceId);
    if (!data) return { sent: 0, failed: 0, skipped: "no-order" };

    const subject = fillVariables(pick(template.subject, locale), data.vars);
    let body = fillVariables(pick(template.body, locale), data.vars);
    // The booking page promises the IBAN with the confirmation. A confirmation
    // text written before {bank} existed (or without it) still carries it.
    if (template.trigger === "booking_confirmed" && data.vars.bank && !pick(template.body, locale).includes("{bank}")) {
      body = withBankDetails(body, data.vars.bank);
    }

    try {
      await sendFreeformMail({ to: data.order.contactEmail, subject, body, locale, tag: `message:${key}` });
      await db.insert(messageLog).values({ templateKey: key, orderId, channel: "email", recipient: data.order.contactEmail, status: "sent" });
      return { sent: 1, failed: 0 };
    } catch (error) {
      logger.error({ err: error, template: key, orderId }, "Customer message could not be sent");
      await db.insert(messageLog).values({
        templateKey: key,
        orderId,
        channel: "email",
        recipient: data.order.contactEmail,
        status: "failed",
        error: error instanceof Error ? error.message.slice(0, 500) : "Unknown error",
      });
      return { sent: 0, failed: 1 };
    }
  } catch (error) {
    logger.error({ err: error, template: key, orderId }, "Customer message failed before sending");
    return { sent: 0, failed: 0, skipped: "error" };
  }
}

/**
 * Renders one automatic message (built-in or custom, by key) for one order,
 * sends it on every channel that can send today and writes each attempt to
 * the sent log.
 *
 * Only email has a provider; SMS and WhatsApp are kept on the template so the
 * office can choose them now, and are skipped (not logged) until one is
 * connected. Never throws: a confirmation email that bounces must not undo
 * the confirmation, so the caller can `void sendTemplate(...)`.
 *
 * `onlyOnce` makes it idempotent per message and order — what the scheduled
 * messages use so a job that runs every few minutes reminds each customer once.
 */
export async function sendTemplate(key: string, orderId: string, options: SendOptions = {}): Promise<SendResult> {
  try {
    const template = (await getTemplates()).find((t) => t.key === key);
    if (!template) return { sent: 0, failed: 0, skipped: "not-found" };
    return await sendLoaded(template, orderId, options);
  } catch (error) {
    logger.error({ err: error, template: key, orderId }, "Customer message failed before sending");
    return { sent: 0, failed: 0, skipped: "error" };
  }
}

export interface TriggerResult {
  sent: number;
  failed: number;
  /** Each message that was tried, by key. */
  byKey: Record<string, SendResult>;
}

async function sendTriggerWith(
  templates: Template[],
  trigger: Trigger,
  orderId: string,
  options: SendOptions & { skipKeys?: readonly string[] },
): Promise<TriggerResult> {
  const result: TriggerResult = { sent: 0, failed: 0, byKey: {} };
  for (const template of templates) {
    if (template.trigger !== trigger || !template.isEnabled || options.skipKeys?.includes(template.key)) continue;
    const one = await sendLoaded(template, orderId, { invoiceId: options.invoiceId, onlyOnce: options.onlyOnce });
    result.byKey[template.key] = one;
    result.sent += one.sent;
    result.failed += one.failed;
  }
  return result;
}

/**
 * Every enabled message on a trigger — the built-in one and any the office
 * wrote for it — to one order, each as `sendTemplate` would send it.
 * `skipKeys` leaves out messages the caller sends its own way (the invoice
 * email, say). Never throws.
 */
export async function sendForTrigger(
  trigger: Trigger,
  orderId: string,
  options: SendOptions & { skipKeys?: readonly string[] } = {},
): Promise<TriggerResult> {
  try {
    return await sendTriggerWith(await getTemplates(), trigger, orderId, options);
  } catch (error) {
    logger.error({ err: error, trigger, orderId }, "Customer messages failed before sending");
    return { sent: 0, failed: 0, byKey: {} };
  }
}

/**
 * "Send test": the template as it stands on screen (drafts included), filled
 * with sample values, to the person pressing the button. Logged as "test".
 */
export async function sendTestMessage(input: {
  key: string;
  to: string;
  locale: Locale;
  subject: Localized;
  body: Localized;
}): Promise<void> {
  const vars = sampleVariables(input.locale);
  const subject = `[Test] ${fillVariables(pick(input.subject, input.locale), vars)}`;
  const body = fillVariables(pick(input.body, input.locale), vars);

  try {
    await sendFreeformMail({ to: input.to, subject, body, locale: input.locale, tag: `message-test:${input.key}` });
    await db.insert(messageLog).values({ templateKey: input.key, channel: "email", recipient: input.to, status: "test" });
  } catch (error) {
    await db.insert(messageLog).values({
      templateKey: input.key,
      channel: "email",
      recipient: input.to,
      status: "failed",
      error: error instanceof Error ? error.message.slice(0, 500) : "Unknown error",
    });
    throw error;
  }
}

// ── The time-based messages ──────────────────────────────────────────────

const ZONE = "Europe/Berlin";

/** "2026-10-25" and the hour, on the office's clock. */
function berlinClock(now: Date): { day: string; hour: number } {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: ZONE, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", hourCycle: "h23" }).formatToParts(now);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  return { day: `${get("year")}-${get("month")}-${get("day")}`, hour: Number(get("hour")) };
}

const addDays = (day: string, n: number) => new Date(Date.parse(`${day}T12:00:00Z`) + n * 864e5).toISOString().slice(0, 10);

/** Messages sent per clock trigger (built-in and custom together). */
export interface ScheduledRun {
  /** "day_before" messages. */
  reminder: number;
  /** "after_service" messages. */
  reviewRequest: number;
  /** "invoice_overdue" messages. */
  paymentReminder: number;
  notifications: number;
}

/**
 * The messages that go out on a clock rather than on an event, plus any
 * scheduled notification that has come due. Safe to run as often as wanted
 * (every 15 minutes is plenty): each message goes to each order once.
 *
 *  - day_before (the reminder): from 18:00 Berlin time, for confirmed jobs
 *    scheduled tomorrow;
 *  - after_service (the review request): a day after an order was completed,
 *    unless the customer has already reviewed it (orders completed more than
 *    two weeks ago are left alone, so switching a message on does not mail
 *    old customers);
 *  - invoice_overdue (the payment reminder): seven days after an unpaid
 *    invoice fell due (looking back sixty days for the same reason). The
 *    built-in payment reminder also counts the reminder on the invoice, as the
 *    Invoices screen's own "Reminder" does.
 *
 * Every enabled message on the trigger goes out, the office's own included.
 */
export async function runScheduledMessages(now: Date = new Date()): Promise<ScheduledRun> {
  const result: ScheduledRun = { reminder: 0, reviewRequest: 0, paymentReminder: 0, notifications: 0 };
  const clock = berlinClock(now);
  const templates = await getTemplates();
  const anyOn = (trigger: Trigger) => templates.some((t) => t.trigger === trigger && t.isEnabled);

  if (clock.hour >= 18 && anyOn("day_before")) {
    const tomorrow = addDays(clock.day, 1);
    const due = await db
      .select({ id: orders.id })
      .from(orders)
      .where(and(eq(orders.status, "confirmed"), eq(orders.scheduledDate, tomorrow)));
    for (const order of due) {
      result.reminder += (await sendTriggerWith(templates, "day_before", order.id, { onlyOnce: true })).sent;
    }
  }

  if (anyOn("after_service")) {
    const completed = await db
      .select({ id: orders.id })
      .from(orders)
      .leftJoin(reviews, eq(reviews.orderId, orders.id))
      .where(
        and(
          eq(orders.status, "completed"),
          lte(orders.completedAt, new Date(now.getTime() - 864e5)),
          gte(orders.completedAt, new Date(now.getTime() - 14 * 864e5)),
          isNull(reviews.id),
        ),
      );
    for (const order of completed) {
      result.reviewRequest += (await sendTriggerWith(templates, "after_service", order.id, { onlyOnce: true })).sent;
    }
  }

  if (anyOn("invoice_overdue")) {
    const overdue = await db
      .select({ id: invoices.id, orderId: invoices.orderId })
      .from(invoices)
      .where(
        and(
          isNull(invoices.paidAt),
          inArray(invoices.status, ["sent", "overdue"]),
          lte(invoices.dueDate, addDays(clock.day, -7)),
          gte(invoices.dueDate, addDays(clock.day, -60)),
        ),
      );
    for (const invoice of overdue) {
      const sent = await sendTriggerWith(templates, "invoice_overdue", invoice.orderId, { invoiceId: invoice.id, onlyOnce: true });
      result.paymentReminder += sent.sent;
      // Only the built-in payment reminder counts as a reminder on the invoice.
      if (sent.byKey.payment_reminder?.sent) {
        await db
          .update(invoices)
          .set({
            remindersSent: sql`${invoices.remindersSent} + 1`,
            lastReminderAt: now,
            // Stage 1 of the dunning run (invoices/dunning.ts), which takes over from here.
            dunning: sql`${invoices.dunning} || ${JSON.stringify([{ stage: 1, at: now.toISOString(), fee: "0.00" }])}::jsonb`,
            updatedAt: now,
          })
          .where(eq(invoices.id, invoice.id));
      }
    }
  }

  result.notifications = await dispatchDueNotifications(now);
  return result;
}

export { isKey };
