import { db, schema } from "@mon/db";
import { desc, eq, sql } from "drizzle-orm";
import { Router } from "express";
import { z } from "zod";

import { AppError } from "../../lib/errors.js";
import { asyncHandler } from "../../middleware/error-handler.js";
import { requireAuth } from "../../middleware/require-auth.js";
import { requirePermission } from "../../middleware/require-permission.js";
import { validate, validatedParams } from "../../middleware/validate.js";
import { recordAudit } from "../audit/audit.service.js";
import { listCodesWithUses } from "./discounts.service.js";
import "./discounts.publisher.js";

const { discountCodes, orders } = schema;

export const discountsRouter: Router = Router();

// Reading the list and editing it are the same capability here: a code's value
// is the sensitive part, so there is nothing on these routes that someone
// without `discounts.write` should see. Naming the capability rather than the
// role also stops super_admin from being locked out, as `requireRole("admin")`
// did. Validation of a code at quote time is a separate, unauthenticated path
// inside the quotes service.
discountsRouter.use(requireAuth, requirePermission("discounts.write"));

/**
 * Every code with what the dashboard's table shows: who may use it
 * (`audience`), its last valid day in office time (`validUntilDate`) and how
 * many orders used it (`uses`). Edits go through drafts (domain "discounts",
 * see discounts.publisher.ts), so this always lists the published codes.
 */
discountsRouter.get(
  "/",
  asyncHandler(async (_req, res) => {
    res.json({ codes: await listCodesWithUses() });
  }),
);

/** The customers' emails, for the "Who can use it" suggestions. */
discountsRouter.get(
  "/customer-emails",
  asyncHandler(async (_req, res) => {
    const rows = await db
      .select({ email: sql<string>`lower(${orders.contactEmail})`, last: sql<string>`max(${orders.createdAt})` })
      .from(orders)
      .groupBy(sql`lower(${orders.contactEmail})`)
      .orderBy(desc(sql`max(${orders.createdAt})`))
      .limit(500);
    res.json({ emails: rows.map((row) => row.email).filter(Boolean) });
  }),
);

const codeBody = z
  .object({
    code: z
      .string()
      .trim()
      .toUpperCase()
      .min(3)
      .max(40)
      .regex(/^[A-Z0-9_-]+$/, "Use letters, digits, hyphen or underscore only."),
    kind: z.enum(["percentage", "fixed"]),
    value: z.string().regex(/^\d+(\.\d{1,2})?$/).refine((value) => Number.parseFloat(value) > 0, "The discount must be above 0."),
    maxUses: z.number().int().positive().nullable().default(null),
    minOrderValue: z.string().regex(/^\d+(\.\d{1,2})?$/).nullable().default(null),
    validFrom: z.string().datetime().nullable().default(null),
    validUntil: z.string().datetime().nullable().default(null),
  })
  // The engine clamps a discount so it can never produce a negative invoice,
  // but rejecting an impossible percentage here keeps the stored data honest.
  .refine((value) => value.kind !== "percentage" || Number.parseFloat(value.value) <= 100, {
    message: "A percentage discount cannot exceed 100.",
    path: ["value"],
  })
  .refine(
    (value) =>
      value.validFrom === null ||
      value.validUntil === null ||
      new Date(value.validFrom) < new Date(value.validUntil),
    { message: "validFrom must precede validUntil.", path: ["validUntil"] },
  );

discountsRouter.post(
  "/",
  validate({ body: codeBody }),
  asyncHandler(async (req, res) => {
    const body = req.body as z.infer<typeof codeBody>;

    const [created] = await db
      .insert(discountCodes)
      .values({
        ...body,
        validFrom: body.validFrom ? new Date(body.validFrom) : null,
        validUntil: body.validUntil ? new Date(body.validUntil) : null,
      })
      .returning();

    await recordAudit({
      actor: { id: req.user!.id, email: req.user!.email },
      action: "discount.created",
      entityType: "discount_code",
      entityId: created!.code,
      changes: { kind: body.kind, value: body.value, maxUses: body.maxUses },
      requestId: req.requestId,
    });

    res.status(201).json(created);
  }),
);

/**
 * Codes are disabled, never deleted: `orders.discount_code` references them,
 * and deleting one would make historical invoices unexplainable.
 */
discountsRouter.patch(
  "/:code",
  validate({
    params: z.object({ code: z.string().min(1).max(40) }),
    body: z.object({ isActive: z.boolean() }),
  }),
  asyncHandler(async (req, res) => {
    const code = validatedParams<{ code: string }>(req).code.toUpperCase();

    const updated = await db.transaction(async (tx) => {
      const [before] = await tx.select().from(discountCodes).where(eq(discountCodes.code, code)).for("update");
      if (!before) throw AppError.notFound("Discount code");
      const [saved] = await tx.update(discountCodes).set({ isActive: req.body.isActive }).where(eq(discountCodes.code, code)).returning();

      await recordAudit({
        actor: { id: req.user!.id, email: req.user!.email },
        action: saved!.isActive ? "discount.enabled" : "discount.disabled",
        entityType: "discount_code",
        entityId: code,
        changes: { isActive: { from: before.isActive, to: saved!.isActive } },
        requestId: req.requestId,
      }, tx);
      return saved;
    });

    res.json(updated);
  }),
);
