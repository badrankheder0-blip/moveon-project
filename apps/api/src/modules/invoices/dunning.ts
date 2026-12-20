import { db, schema } from "@mon/db";
import { and, eq, inArray, isNull, lte, sql } from "drizzle-orm";

import { logger } from "../../lib/logger.js";
import { recordAudit, type AuditActor } from "../audit/audit.service.js";
import { renderInvoicePdf } from "./invoice-documents.js";
import { sendInvoiceMail, type InvoiceMailResult } from "./invoice-mail.js";
import { outstandingOn, type InvoiceRow } from "./invoices.service.js";

const { invoices, orders, siteSettings } = schema;

/**
 * Dunning in three stages.
 *
 *  1. Payment reminder (Zahlungserinnerung): seven days after the due date,
 *     sent by Customer messages ("invoice_overdue"), or by hand.
 *  2. First Mahnung: `company.dunning2Days` days after the reminder (14 if
 *     unset), with the fee in `company.dunning2Fee` (none if unset).
 *  3. Second and final Mahnung: `company.dunning3Days` after the first
 *     (14), with `company.dunning3Fee`.
 *
 * Setting a stage's days to 0 switches it off. Fees are a separate claim and
 * are never written onto the invoice — a sent invoice does not change — but
 * kept in its dunning record and named in the letter with what is now due.
 * Each letter goes out at most once per stage; a payment stops the run.
 */
export const DUNNING_KEYS = {
  days2: "company.dunning2Days",
  fee2: "company.dunning2Fee",
  days3: "company.dunning3Days",
  fee3: "company.dunning3Fee",
} as const;

const DEFAULT_GAP_DAYS = 14;

export interface DunningSettings {
  stages: Record<2 | 3, { days: number; fee: string } | null>;
}

const money = (value: string | undefined) => {
  const n = Number.parseFloat(String(value ?? "").replace(",", "."));
  return Number.isFinite(n) && n > 0 ? n.toFixed(2) : "0.00";
};

export async function loadDunningSettings(): Promise<DunningSettings> {
  const rows = await db
    .select({ key: siteSettings.key, value: siteSettings.value })
    .from(siteSettings)
    .where(inArray(siteSettings.key, Object.values(DUNNING_KEYS)));
  const get = (key: string) => rows.find((row) => row.key === key)?.value.trim() ?? "";
  const stage = (daysKey: string, feeKey: string) => {
    const raw = get(daysKey);
    const days = raw === "" ? DEFAULT_GAP_DAYS : Number.parseInt(raw, 10);
    return Number.isFinite(days) && days > 0 ? { days, fee: money(get(feeKey)) } : null;
  };
  return { stages: { 2: stage(DUNNING_KEYS.days2, DUNNING_KEYS.fee2), 3: stage(DUNNING_KEYS.days3, DUNNING_KEYS.fee3) } };
}

const STAGE_LABEL: Record<number, string> = { 1: "Zahlungserinnerung", 2: "1. Mahnung", 3: "2. Mahnung" };

/**
 * Sends the next letter for an unpaid invoice — the reminder, then the first,
 * then the final Mahnung — and records it. `stage` is the letter to send.
 */
export async function sendDunningLetter(
  invoice: InvoiceRow,
  orderReference: string | null,
  stage: 1 | 2 | 3,
  context: { actor: AuditActor; ipAddress?: string | undefined; requestId?: string | undefined; manual: boolean; at?: Date },
  settings?: DunningSettings,
): Promise<{ invoice: InvoiceRow; mail: InvoiceMailResult }> {
  const [order] = await db.select({ locale: orders.locale, paidAmount: orders.paidAmount }).from(orders).where(eq(orders.id, invoice.orderId)).limit(1);
  const locale = order?.locale ?? "de";
  const pdf = await renderInvoicePdf({ invoice, orderReference, outstanding: outstandingOn(invoice, order?.paidAmount ?? null) });
  const attachments = [{ filename: `Rechnung_${invoice.number}.pdf`, content: pdf, contentType: "application/pdf" }];

  const fee = stage === 1 ? "0.00" : ((settings ?? (await loadDunningSettings())).stages[stage]?.fee ?? "0.00");
  const fees = ((invoice.dunning ?? []).reduce((sum, entry) => sum + Number(entry.fee || 0), 0) + Number(fee)).toFixed(2);

  const mail =
    stage === 1
      ? await sendInvoiceMail("reminder", invoice, locale, attachments)
      : await sendInvoiceMail("dunning", invoice, locale, attachments, { stage, fee, fees });

  // The run's own moment (runDunning's `now`), so the gap to the next stage counts from it.
  const now = context.at ?? new Date();
  const entry = { stage, at: now.toISOString(), fee, ...(context.manual ? { manual: true } : {}) };
  const [row] = await db
    .update(invoices)
    .set({
      remindersSent: sql`greatest(${invoices.remindersSent}, ${stage})`,
      lastReminderAt: now,
      dunning: sql`${invoices.dunning} || ${JSON.stringify([entry])}::jsonb`,
      updatedAt: now,
    })
    .where(eq(invoices.id, invoice.id))
    .returning();

  await recordAudit({
    actor: context.actor,
    action: stage === 1 ? "invoice.reminded" : "invoice.dunned",
    entityType: "invoice",
    entityId: invoice.id,
    entityLabel: invoice.number,
    changes: { number: invoice.number, letter: STAGE_LABEL[stage], fee, to: mail.to, manual: context.manual },
    ipAddress: context.ipAddress,
    requestId: context.requestId,
  });

  return { invoice: row!, mail };
}

/**
 * The automatic run: every unpaid invoice whose last letter is old enough
 * gets the next Mahnung. The reminder itself (stage 1) comes from Customer
 * messages; this takes over from there.
 */
export async function runDunning(now: Date = new Date()): Promise<number> {
  const settings = await loadDunningSettings();
  let sent = 0;

  for (const stage of [2, 3] as const) {
    const config = settings.stages[stage];
    if (!config) continue;
    const before = new Date(now.getTime() - config.days * 864e5);
    const due = await db
      .select({ invoice: invoices, reference: orders.reference })
      .from(invoices)
      .innerJoin(orders, eq(orders.id, invoices.orderId))
      .where(and(eq(invoices.status, "sent"), isNull(invoices.paidAt), eq(invoices.remindersSent, stage - 1), lte(invoices.lastReminderAt, before)));

    for (const { invoice, reference } of due) {
      if (!invoice.customer.email) continue;
      try {
        await sendDunningLetter(invoice, reference, stage, { actor: { name: "Mahnwesen", isSystem: true }, manual: false, at: now }, settings);
        sent += 1;
      } catch (error) {
        logger.error({ err: error, invoice: invoice.number, stage }, "Dunning letter failed");
      }
    }
  }
  return sent;
}
