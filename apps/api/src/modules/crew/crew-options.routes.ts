import { randomBytes } from "node:crypto";

import { db, schema } from "@mon/db";
import { and, asc, count, eq, max } from "drizzle-orm";
import { Router } from "express";
import { z } from "zod";

import { AppError } from "../../lib/errors.js";
import { asyncHandler } from "../../middleware/error-handler.js";
import { requireAuth } from "../../middleware/require-auth.js";
import { requirePermission } from "../../middleware/require-permission.js";
import { validate, validatedParams } from "../../middleware/validate.js";
import { recordAudit } from "../audit/audit.service.js";

const { crewOptions, employees } = schema;

/**
 * The choices for an employee's role and status, edited in Settings beside
 * the teams. Reading them needs `orders.read`, like the teams; changing them
 * is Settings' work (`settings.write`), like teams and vehicles.
 *
 * An option still used by an employee cannot be deleted: the person would be
 * left with a role or status no list can show. Move them first.
 */
export const crewOptionsRouter: Router = Router();
crewOptionsRouter.use(requireAuth);

const KIND = z.enum(["role", "status"]);
type Kind = z.infer<typeof KIND>;
const COLOUR = /^#[0-9a-fA-F]{6}$/;

type OptionRow = typeof crewOptions.$inferSelect;

const optionOut = (row: OptionRow, used = 0) => ({
  id: row.id,
  kind: row.kind as Kind,
  key: row.key,
  label: row.label,
  colour: row.colour,
  builtIn: row.builtIn,
  sortOrder: row.sortOrder,
  used,
});

/** Both lists, in order, each option with how many employees have it. */
export async function listOptions() {
  const [rows, roles, statuses] = await Promise.all([
    db.select().from(crewOptions).orderBy(asc(crewOptions.kind), asc(crewOptions.sortOrder), asc(crewOptions.createdAt)),
    db.select({ key: employees.role, n: count() }).from(employees).groupBy(employees.role),
    db.select({ key: employees.status, n: count() }).from(employees).groupBy(employees.status),
  ]);
  const used = { role: new Map(roles.map((r) => [r.key, r.n])), status: new Map(statuses.map((r) => [r.key, r.n])) };
  return rows.map((row) => optionOut(row, used[row.kind as Kind]?.get(row.key) ?? 0));
}

const usedBy = async (kind: Kind, key: string) => {
  const column = kind === "role" ? employees.role : employees.status;
  const [row] = await db.select({ n: count() }).from(employees).where(eq(column, key));
  return row?.n ?? 0;
};

crewOptionsRouter.get(
  "/",
  requirePermission("orders.read"),
  asyncHandler(async (_req, res) => {
    res.json({ options: await listOptions() });
  }),
);

const createBody = z.object({
  kind: KIND,
  label: z.string().trim().min(1, "Enter a name.").max(60),
  colour: z.string().regex(COLOUR, "Expected a colour such as #d71635.").optional(),
});

crewOptionsRouter.post(
  "/",
  requirePermission("settings.write"),
  validate({ body: createBody }),
  asyncHandler(async (req, res) => {
    const body = req.body as z.infer<typeof createBody>;
    const [last] = await db.select({ n: max(crewOptions.sortOrder) }).from(crewOptions).where(eq(crewOptions.kind, body.kind));

    const [created] = await db
      .insert(crewOptions)
      .values({
        kind: body.kind,
        // A stable key of its own, so renaming the option never touches employees.
        key: `c_${randomBytes(5).toString("hex")}`,
        label: body.label,
        colour: body.colour ?? "#5f6b64",
        sortOrder: (last?.n ?? -1) + 1,
      })
      .returning();

    await recordAudit({
      actor: { id: req.user!.id, email: req.user!.email },
      action: "crew.option_created",
      entityType: "crew_option",
      entityId: created!.id,
      changes: { kind: created!.kind, label: created!.label },
      ipAddress: req.ip,
      requestId: req.requestId,
    });

    res.status(201).json({ option: optionOut(created!) });
  }),
);

const idParams = z.object({ id: z.string().uuid() });

const updateBody = z
  .object({
    // Null puts a built-in option back to its translated name.
    label: z.string().trim().max(60).nullable().transform((value) => (value ? value : null)),
    colour: z.string().regex(COLOUR, "Expected a colour such as #d71635."),
    sortOrder: z.number().int().min(0).max(10_000),
  })
  .partial()
  .refine((body) => Object.values(body).some((value) => value !== undefined), "Nothing to change.");

crewOptionsRouter.patch(
  "/:id",
  requirePermission("settings.write"),
  validate({ params: idParams, body: updateBody }),
  asyncHandler(async (req, res) => {
    const { id } = validatedParams<{ id: string }>(req);
    const body = req.body as z.infer<typeof updateBody>;

    const [before] = await db.select().from(crewOptions).where(eq(crewOptions.id, id)).limit(1);
    if (!before) throw AppError.notFound("Option");
    if (body.label === null && !before.builtIn) throw AppError.unprocessable("Enter a name.", { field: "label" });

    const [updated] = await db
      .update(crewOptions)
      .set({ ...body, updatedAt: new Date() })
      .where(eq(crewOptions.id, id))
      .returning();

    await recordAudit({
      actor: { id: req.user!.id, email: req.user!.email },
      action: "crew.option_updated",
      entityType: "crew_option",
      entityId: id,
      changes: { label: { from: before.label, to: updated!.label }, colour: { from: before.colour, to: updated!.colour } },
      ipAddress: req.ip,
      requestId: req.requestId,
    });

    res.json({ option: optionOut(updated!, await usedBy(updated!.kind as Kind, updated!.key)) });
  }),
);

crewOptionsRouter.delete(
  "/:id",
  requirePermission("settings.write"),
  validate({ params: idParams }),
  asyncHandler(async (req, res) => {
    const { id } = validatedParams<{ id: string }>(req);
    const [option] = await db.select().from(crewOptions).where(eq(crewOptions.id, id)).limit(1);
    if (!option) throw AppError.notFound("Option");

    const kind = option.kind as Kind;
    const used = await usedBy(kind, option.key);
    if (used > 0) {
      throw AppError.conflict("OPTION_IN_USE", "Employees still have this option. Move them first.", { used });
    }
    const [{ n: left } = { n: 0 }] = await db.select({ n: count() }).from(crewOptions).where(eq(crewOptions.kind, kind));
    if (left <= 1) throw AppError.conflict("LAST_OPTION", "Keep at least one option.");

    await db.delete(crewOptions).where(and(eq(crewOptions.id, id), eq(crewOptions.kind, kind)));

    await recordAudit({
      actor: { id: req.user!.id, email: req.user!.email },
      action: "crew.option_deleted",
      entityType: "crew_option",
      entityId: id,
      changes: { kind, key: option.key, label: option.label },
      ipAddress: req.ip,
      requestId: req.requestId,
    });

    res.json({ ok: true });
  }),
);
