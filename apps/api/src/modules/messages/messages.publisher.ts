import { schema } from "@mon/db";
import type { Localized } from "@mon/db/schema";
import { and, eq } from "drizzle-orm";
import { z } from "zod";

import { AppError } from "../../lib/errors.js";
import { recordAudit } from "../audit/audit.service.js";
import { registerPublisher } from "../config/publish-registry.js";
import { CHANNELS, CUSTOM_PREFIX, TEMPLATE_DEFAULTS, TRIGGERS, isTemplateKey } from "./messages.defaults.js";

const { messageTemplates, messageCategories } = schema;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const localized = z
  .object({
    de: z.string().max(4000),
    en: z.string().max(4000),
    tr: z.string().max(4000),
    ar: z.string().max(4000),
  })
  .partial();

const deleted = z.object({ deleted: z.literal(true) });

const hasGerman = (text: z.infer<typeof localized> | undefined) => !!text?.de?.trim();

/**
 * One template as the editor drafts it.
 *
 * Draft ref = the template's key (a built-in key or "custom:<uuid>"), or
 * "new:<uuid>" for a message written since the last publish, which becomes
 * "custom:<uuid>". Value = the whole template, so publishing writes exactly
 * what the editor showed, or `{ deleted: true }` for a custom message.
 *
 * A value with a `trigger` is a custom message's: a built-in message's
 * trigger and title are fixed, so its drafts carry neither (and both are
 * ignored if they do).
 */
export const templateValue = z.object({
  isEnabled: z.boolean(),
  channels: z.array(z.enum(CHANNELS)).min(1, "Choose at least one channel.").max(3),
  subject: localized,
  body: localized,
  /** Null = uncategorised. Absent (drafts saved before categories) keeps the current one. */
  categoryId: z.string().uuid().nullable().optional(),
  name: localized.optional(),
  trigger: z.enum(TRIGGERS).optional(),
  sortOrder: z.number().int().min(0).max(10_000).optional(),
});

type TemplateValue = z.infer<typeof templateValue>;

/** What a custom message needs before it can be published, as issues. */
function customProblems(value: TemplateValue): { path: string[]; message: string }[] {
  const out: { path: string[]; message: string }[] = [];
  if (!value.trigger) out.push({ path: ["trigger"], message: "Choose when the message goes out." });
  if (!hasGerman(value.name)) out.push({ path: ["name", "de"], message: "Give the message a German name." });
  if (!hasGerman(value.body)) out.push({ path: ["body", "de"], message: "Write the message in German." });
  if (value.channels.includes("email") && !hasGerman(value.subject)) out.push({ path: ["subject", "de"], message: "Write a German subject for the email." });
  return out;
}

export const templateDraft = z.union([deleted, templateValue]).superRefine((value, ctx) => {
  if ("deleted" in value || value.trigger === undefined) return;
  for (const problem of customProblems(value)) ctx.addIssue({ code: z.ZodIssueCode.custom, ...problem });
});

/** Strips empty languages, so a cleared field falls back to German when sent. */
function clean(text: z.infer<typeof localized> | undefined): Localized {
  return Object.fromEntries(Object.entries(text ?? {}).filter(([, v]) => typeof v === "string" && v.trim() !== "")) as Localized;
}

/** The template key a draft ref stands for, or null for a ref that names none. */
function keyOf(ref: string): string | null {
  if (isTemplateKey(ref)) return ref;
  const id = ref.startsWith("new:") ? ref.slice(4) : ref.startsWith(CUSTOM_PREFIX) ? ref.slice(CUSTOM_PREFIX.length) : null;
  return id && UUID.test(id) ? `${CUSTOM_PREFIX}${id.toLowerCase()}` : null;
}

registerPublisher("messages", {
  permission: "settings.write",
  schema: templateDraft,
  apply: async (tx, rows, actor) => {
    const now = new Date();
    for (const row of rows) {
      const key = keyOf(row.ref);
      if (!key) continue;
      const parsed = templateDraft.safeParse(row.value);
      if (!parsed.success) continue;
      const value = parsed.data;
      const [existing] = await tx.select().from(messageTemplates).where(eq(messageTemplates.key, key)).limit(1);

      // ── Built-in: text, channels, switch and category; trigger fixed. ──
      if (isTemplateKey(key)) {
        if ("deleted" in value) continue; // never removed
        const fallback = TEMPLATE_DEFAULTS[key];
        const channels = [...new Set(value.channels)];
        // German is what every other language falls back to; never publish it empty.
        const subject = { ...clean(value.subject), de: value.subject.de?.trim() || fallback.subject.de };
        const body = { ...clean(value.body), de: value.body.de?.trim() || fallback.body.de };
        const categoryId = value.categoryId !== undefined ? value.categoryId : existing ? existing.categoryId : fallback.categoryId;
        const values = {
          isEnabled: value.isEnabled,
          channels,
          subject,
          body,
          categoryId,
          trigger: fallback.trigger,
          isSystem: true,
          sortOrder: fallback.sortOrder,
          updatedBy: actor.id,
          updatedAt: now,
        };

        await tx
          .insert(messageTemplates)
          .values({ key, ...values })
          .onConflictDoUpdate({ target: messageTemplates.key, set: values });

        await recordAudit(
          { actor, action: "message_template.published", entityType: "message_template", entityId: key, entityLabel: key, changes: { isEnabled: value.isEnabled, channels, categoryId } },
          tx,
        );
        continue;
      }

      // ── Custom ──
      if ("deleted" in value) {
        const removed = await tx
          .delete(messageTemplates)
          .where(and(eq(messageTemplates.key, key), eq(messageTemplates.isSystem, false)))
          .returning({ name: messageTemplates.name });
        if (removed.length) {
          await recordAudit(
            { actor, action: "message_template.deleted", entityType: "message_template", entityId: key, entityLabel: removed[0]!.name?.de ?? key },
            tx,
          );
        }
        continue;
      }

      // A draft without a trigger keeps the message's own (drafts saved by an
      // older screen); a brand-new message must say when it goes out.
      const checked: TemplateValue = { ...value, trigger: value.trigger ?? (existing?.trigger as TemplateValue["trigger"]), name: value.name ?? existing?.name ?? undefined };
      const problems = customProblems(checked);
      if (problems.length) {
        throw AppError.badRequest(`Customer message "${clean(checked.name).de ?? key}": ${problems.map((p) => p.message).join(" ")}`, { key, problems });
      }

      const channels = [...new Set(value.channels)];
      const name = clean(checked.name);
      const values = {
        isEnabled: value.isEnabled,
        channels,
        subject: clean(value.subject),
        body: clean(value.body),
        name,
        trigger: checked.trigger!,
        categoryId: value.categoryId !== undefined ? value.categoryId : (existing?.categoryId ?? null),
        isSystem: false,
        sortOrder: value.sortOrder ?? existing?.sortOrder ?? 0,
        updatedBy: actor.id,
        updatedAt: now,
      };

      await tx
        .insert(messageTemplates)
        .values({ key, ...values })
        .onConflictDoUpdate({ target: messageTemplates.key, set: values });

      await recordAudit(
        {
          actor,
          action: existing ? "message_template.published" : "message_template.created",
          entityType: "message_template",
          entityId: key,
          entityLabel: name.de ?? key,
          changes: { name, trigger: values.trigger, isEnabled: values.isEnabled, channels, categoryId: values.categoryId },
        },
        tx,
      );
    }
  },
});

// ── Categories ─────────────────────────────────────────────────────────────

/**
 * A category as the screen drafts it. Draft ref = the category's id, or
 * "new:<uuid>" for one created since the last publish (the uuid becomes its
 * id, so messages can be filed under it before it is published); value = the
 * category, or `{ deleted: true }` (never for a built-in one).
 */
export const categoryValue = z.object({
  name: localized,
  sortOrder: z.number().int().min(0).max(10_000),
});

export const categoryDraft = z.union([deleted, categoryValue]).superRefine((value, ctx) => {
  if ("deleted" in value) return;
  if (!hasGerman(value.name)) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["name", "de"], message: "Give the category a German name." });
});

function categoryIdOf(ref: string): string | null {
  const id = ref.startsWith("new:") ? ref.slice(4) : ref;
  return UUID.test(id) ? id.toLowerCase() : null;
}

registerPublisher("message-categories", {
  permission: "settings.write",
  schema: categoryDraft,
  apply: async (tx, rows, actor) => {
    const now = new Date();
    for (const row of rows) {
      const id = categoryIdOf(row.ref);
      if (!id) continue;
      const parsed = categoryDraft.safeParse(row.value);
      if (!parsed.success) continue;
      const value = parsed.data;
      const [existing] = await tx.select().from(messageCategories).where(eq(messageCategories.id, id)).limit(1);

      if ("deleted" in value) {
        if (!existing || existing.isSystem) continue;
        await tx.delete(messageCategories).where(and(eq(messageCategories.id, id), eq(messageCategories.isSystem, false)));
        // Its messages stay, uncategorised.
        await tx.update(messageTemplates).set({ categoryId: null }).where(eq(messageTemplates.categoryId, id));
        await recordAudit(
          { actor, action: "message_category.deleted", entityType: "message_category", entityId: id, entityLabel: existing.name.de ?? id },
          tx,
        );
        continue;
      }

      const name = clean(value.name);
      const values = { name, sortOrder: value.sortOrder, updatedAt: now };
      await tx
        .insert(messageCategories)
        .values({ id, ...values, isSystem: false })
        .onConflictDoUpdate({ target: messageCategories.id, set: values });

      await recordAudit(
        {
          actor,
          action: existing ? "message_category.updated" : "message_category.created",
          entityType: "message_category",
          entityId: id,
          entityLabel: name.de ?? id,
          changes: { name, sortOrder: value.sortOrder },
        },
        tx,
      );
    }
  },
});
