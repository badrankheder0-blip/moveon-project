import { schema } from "@mon/db";
import { and, eq } from "drizzle-orm";
import { z } from "zod";

import { AppError } from "../../lib/errors.js";
import { diffFields, recordAudit } from "../audit/audit.service.js";
import { registerPublisher } from "../config/publish-registry.js";
import { QUESTION_TYPES, SERVICE_ICONS, isBuiltinService } from "./services.defaults.js";

const { services } = schema;

/**
 * Services are drafted whole: draft ref = the service key, value = the full
 * service as the dashboard edits it (or `{ deleted: true }` for a custom
 * service being removed). Publishing writes each one to `services`, so the
 * website and the booking planner switch to it in one go.
 */

const localized = (max: number) =>
  z
    .object({
      de: z.string().max(max).optional(),
      en: z.string().max(max).optional(),
      tr: z.string().max(max).optional(),
      ar: z.string().max(max).optional(),
    })
    .strip();

/** The planner's own blocks a custom service's step can show. */
const STEP_BLOCKS = ["address", "access"] as const;

/**
 * A custom service's step id: "questions" (the first step every service
 * published before steps existed has), or one the dashboard generates.
 */
const CUSTOM_STEP_ID = /^(questions|s[a-z0-9]{4,16})$/;

const question = z.object({
  id: z.string().min(1).max(40),
  type: z.enum(QUESTION_TYPES),
  label: localized(200),
  required: z.boolean(),
  options: z.array(localized(120)).max(30).optional(),
});

const step = z.object({
  id: z.string().min(1).max(40),
  title: localized(200).optional(),
  hint: localized(400).optional(),
  // The step's built-in answers the office needs; absent = the planner's own.
  required: z.array(z.string().min(1).max(80)).max(60).optional(),
  questions: z.array(question).max(40).optional(),
  // A custom service's step only: the planner's address and access blocks.
  blocks: z.array(z.enum(STEP_BLOCKS)).max(2).optional(),
});

/** A photo path on this site, or an absolute http(s) URL (an upload's). */
const image = z
  .string()
  .trim()
  .max(1000)
  .regex(/^(\/(?!\/)|https?:\/\/)/, "Use a /images/… path or an http(s) URL.")
  .nullable();

export const serviceValue = z.object({
  key: z.string().regex(/^[a-z0-9][a-z0-9-]{1,39}$/),
  isActive: z.boolean(),
  name: localized(80),
  description: localized(400),
  tagline: localized(120),
  image,
  icon: z.enum(SERVICE_ICONS).nullable(),
  pricingModel: z.string().max(20).optional(),
  flow: z.array(step).max(20),
  sortOrder: z.number().int().min(0).max(10_000),
});

const deleted = z.object({ deleted: z.literal(true) });

/** Drops the languages left out, so a stored text has only the ones written. */
function toLocalized(value: { de?: string | undefined; en?: string | undefined; tr?: string | undefined; ar?: string | undefined }): schema.Localized {
  const out: schema.Localized = {};
  for (const lang of ["de", "en", "tr", "ar"] as const) {
    const text = value[lang];
    if (typeof text === "string") out[lang] = text;
  }
  return out;
}

type ServiceValue = z.infer<typeof serviceValue>;

/**
 * What makes a service's flow one the booking planner can walk.
 *
 * A custom service is a run of planner steps of its own, one per flow entry,
 * in this order (apps/web/lib/booking/catalog.ts, `plannerStep`): "questions"
 * becomes `svc-<key>`, any other id `svc-<key>.<id>`. Each step shows its
 * blocks, then its questions.
 *
 * Two stages, because the dashboard saves a draft on every edit:
 *   draft   — what can never be right: an id the planner cannot route to, a
 *             block listed twice, or blocks on a built-in service;
 *   publish — also what is only unfinished while editing: a service with no
 *             step, an empty step (a blank screen for the customer), and the
 *             access block before the address it describes. "Add step" makes
 *             an empty step, and moving the blocks around passes through the
 *             wrong order, so the draft must accept both for a moment.
 */
function checkFlow(value: ServiceValue, stage: "draft" | "publish", ctx: z.RefinementCtx) {
  const issue = (path: (string | number)[], message: string) =>
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["flow", ...path], message });

  // A built-in service's flow entries override the planner's own steps,
  // which already ask for the address and the access where they need them.
  if (isBuiltinService(value.key)) {
    for (const [index, step] of value.flow.entries()) {
      if (step.blocks !== undefined) issue([index, "blocks"], "Only a custom service's steps can hold the address or access block.");
    }
    return;
  }

  if (stage === "publish" && value.flow.length === 0) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["flow"], message: "A custom service needs at least one booking step." });
    return;
  }

  const seen = new Set<string>();
  const placed: Partial<Record<(typeof STEP_BLOCKS)[number], number>> = {};

  for (const [index, step] of value.flow.entries()) {
    const number = index + 1;

    if (!CUSTOM_STEP_ID.test(step.id)) {
      issue([index, "id"], `Step ${number} has an id the booking site cannot use ("${step.id}"). Use "questions" or "s" followed by 4–16 lowercase letters or digits.`);
    } else if (seen.has(step.id)) {
      issue([index, "id"], `Step ${number} uses the id "${step.id}" of an earlier step. Every step needs its own id.`);
    }
    seen.add(step.id);

    const blocks = step.blocks ?? [];
    for (const block of new Set(blocks)) {
      if (blocks.filter((entry) => entry === block).length > 1) {
        issue([index, "blocks"], `Step ${number} lists the ${block} block twice.`);
      }
      const earlier = placed[block];
      if (earlier !== undefined) {
        issue([index, "blocks"], `Step ${number} repeats the ${block} block of step ${earlier + 1}. A service asks for it once.`);
      } else {
        placed[block] = index;
      }
    }

    if (stage === "publish" && blocks.length === 0 && (step.questions?.length ?? 0) === 0) {
      issue([index], `Step ${number} is empty. Add the address block, the access block or a question, or delete the step.`);
    }
  }

  if (stage === "publish" && placed.address !== undefined && placed.access !== undefined && placed.access < placed.address) {
    issue(
      [placed.access, "blocks"],
      `The access block (step ${placed.access + 1}) comes before the address block (step ${placed.address + 1}). Ask where the service happens first.`,
    );
  }
}

const serviceShape = z.union([deleted, serviceValue]);

/** A service as the dashboard saves it, after every edit. */
export const serviceDraft = serviceShape.superRefine((value, ctx) => {
  if (!("deleted" in value)) checkFlow(value, "draft", ctx);
});

/** A service as "Save & publish" accepts it: complete, so the planner can show it. */
export const servicePublishable = serviceShape.superRefine((value, ctx) => {
  if ("deleted" in value) return;
  if (!Object.values(value.name).some((text) => typeof text === "string" && text.trim())) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["name"], message: "A service needs a name in at least one language before it can be published." });
  }
  checkFlow(value, "publish", ctx);
});

registerPublisher("services", {
  permission: "catalog.write",
  schema: serviceDraft,
  apply: async (tx, rows, actor) => {
    for (const row of rows) {
      const key = row.ref;
      const result = servicePublishable.safeParse(row.value);
      if (!result.success) {
        // Named after the service, so the office knows which one to fix.
        const issues = result.error.issues.map((entry) => ({ path: entry.path.join("."), message: entry.message }));
        throw AppError.unprocessable(`Service "${key}" cannot be published: ${issues.map((entry) => entry.message).join(" ")}`, { issues });
      }
      const parsed = result.data;

      if ("deleted" in parsed) {
        // The four built-in services can be hidden, never removed: the
        // planner's steps and the pricing engine are written around them.
        if (isBuiltinService(key)) continue;
        await tx.delete(services).where(and(eq(services.key, key), eq(services.isBuiltin, false)));
        await recordAudit({ actor, action: "service.deleted", entityType: "service", entityId: key }, tx);
        continue;
      }

      const [before] = await tx.select().from(services).where(eq(services.key, key)).for("update");
      const builtin = isBuiltinService(key);
      const values = {
        isBuiltin: builtin,
        isActive: parsed.isActive,
        name: toLocalized(parsed.name),
        description: toLocalized(parsed.description),
        tagline: toLocalized(parsed.tagline),
        image: parsed.image || null,
        icon: parsed.icon,
        // Custom services can only be priced by the team for now.
        pricingModel: builtin ? "builtin" : "quote",
        flow: parsed.flow as schema.FlowStep[],
        sortOrder: parsed.sortOrder,
      };

      await tx
        .insert(services)
        .values({ key, ...values })
        .onConflictDoUpdate({ target: services.key, set: { ...values, updatedAt: new Date() } });

      await recordAudit(
        {
          actor,
          action: before ? "service.updated" : "service.created",
          entityType: "service",
          entityId: key,
          changes: before ? diffFields(before, values) : values,
        },
        tx,
      );
    }
  },
});
