import { db, schema } from "@mon/db";
import { and, asc, eq, inArray } from "drizzle-orm";
import { Router } from "express";
import { z } from "zod";

import { AppError } from "../../lib/errors.js";
import { asyncHandler } from "../../middleware/error-handler.js";
import { optionalAuth, requireAuth } from "../../middleware/require-auth.js";
import { hasPermission, requirePermission } from "../../middleware/require-permission.js";
import { validate, validatedParams, validatedQuery } from "../../middleware/validate.js";
import { diffFields, recordAudit } from "../audit/audit.service.js";

const { catalogItems, catalogSets, CATALOG_ROOMS } = schema;
export const catalogRouter: Router = Router();

const listQuery = z.object({
  kind: z.enum(["furniture", "cleaning", "special"]).optional(),
  category: z.string().trim().max(80).optional(),
  /** Honoured only for callers with `catalog.write`; ignored for everyone else. */
  includeInactive: z.coerce.boolean().default(false),
});

/**
 * Public: the calculator needs the catalog before anyone signs in.
 *
 * `optionalAuth` is not a guard — anonymous callers still get the full active
 * catalogue. It exists only so the handler can tell whether the caller holds
 * `catalog.write`, because `includeInactive` must never be honoured for the
 * public: a retired item is a business decision the calculator should not see.
 */
catalogRouter.get(
  "/",
  optionalAuth,
  validate({ query: listQuery }),
  asyncHandler(async (req, res) => {
    const query = validatedQuery<z.infer<typeof listQuery>>(req);

    const mayManageCatalog =
      req.user !== undefined && (await hasPermission(req.user.id, "catalog.write"));

    const filters = [];

    // Asking for inactive items without the capability is not an error; it is
    // simply ignored, so a stale admin tab degrades to the public view instead
    // of failing.
    if (!(query.includeInactive && mayManageCatalog)) {
      filters.push(eq(catalogItems.isActive, true));
    }

    if (query.kind) filters.push(eq(catalogItems.kind, query.kind));
    if (query.category) filters.push(eq(catalogItems.category, query.category));

    const rows = await db
      .select({
        id: catalogItems.id,
        kind: catalogItems.kind,
        category: catalogItems.category,
        name: catalogItems.name,
        // The name in English, Arabic and Turkish; German is `name`.
        nameI18n: catalogItems.nameI18n,
        price: catalogItems.price,
        disposalPrice: catalogItems.disposalPrice,
        assemblyPrice: catalogItems.assemblyPrice,
        disassemblyPrice: catalogItems.disassemblyPrice,
        // Not a price: the planner sums it into the cargo volume it shows and
        // the crew it suggests. The quote itself still comes from the server.
        volumeM3: catalogItems.volumeM3,
        // The rooms the planner offers a piece of furniture in, ready to pick.
        rooms: catalogItems.rooms,
        code: catalogItems.code,
        isActive: catalogItems.isActive,
      })
      .from(catalogItems)
      .where(and(...filters))
      .orderBy(asc(catalogItems.category), asc(catalogItems.sortOrder));

    // The public shape is unchanged; `isActive` only means something to a
    // caller who can see inactive rows in the first place.
    const items = mayManageCatalog
      ? rows
      : rows.map(({ isActive: _isActive, ...item }) => item);

    res.json({ items });
  }),
);

// ── Room sets ─────────────────────────────────────────────────────────────
// Ready-made furniture for a room ("Schlafzimmer für 2 Personen"), offered by
// the planner under "Custom item". Public to read like the catalogue; edited
// by whoever may edit the catalogue.

const setsQuery = z.object({ includeInactive: z.coerce.boolean().default(false) });

catalogRouter.get(
  "/sets",
  optionalAuth,
  validate({ query: setsQuery }),
  asyncHandler(async (req, res) => {
    const query = validatedQuery<z.infer<typeof setsQuery>>(req);
    const mayManage = req.user !== undefined && (await hasPermission(req.user.id, "catalog.write"));
    const rows = await db
      .select()
      .from(catalogSets)
      .where(query.includeInactive && mayManage ? undefined : eq(catalogSets.isActive, true))
      .orderBy(asc(catalogSets.room), asc(catalogSets.sortOrder), asc(catalogSets.createdAt));
    res.json({
      sets: rows.map((row) => ({
        id: row.id,
        room: row.room,
        name: row.name,
        nameI18n: row.nameI18n,
        items: row.items,
        sortOrder: row.sortOrder,
        ...(mayManage ? { isActive: row.isActive } : {}),
      })),
    });
  }),
);

const i18nNames = z
  .object({ en: z.string().trim().max(120), ar: z.string().trim().max(120), tr: z.string().trim().max(120) })
  .partial()
  .transform((names) => Object.fromEntries(Object.entries(names).filter(([, value]) => value)) as Partial<Record<"en" | "ar" | "tr", string>>);

const setBody = z.object({
  room: z.enum(CATALOG_ROOMS),
  name: z.string().trim().min(1).max(120),
  nameI18n: i18nNames.optional(),
  /** The pieces; the same piece twice is counted once, with both counts added. */
  items: z
    .array(z.object({ catalogId: z.string().uuid(), count: z.number().int().min(1).max(99) }))
    .min(1)
    .max(40)
    .transform((pieces) => {
      const counts = new Map<string, number>();
      for (const piece of pieces) counts.set(piece.catalogId, Math.min(99, (counts.get(piece.catalogId) ?? 0) + piece.count));
      return [...counts].map(([catalogId, count]) => ({ catalogId, count }));
    }),
  isActive: z.boolean().default(true),
  sortOrder: z.number().int().min(0).max(999).default(0),
});

/** Every piece of a set is a piece of furniture in the catalogue. */
async function checkPieces(pieces: { catalogId: string }[] | undefined): Promise<void> {
  if (!pieces?.length) return;
  const ids = pieces.map((piece) => piece.catalogId);
  const found = await db.select({ id: catalogItems.id }).from(catalogItems).where(and(inArray(catalogItems.id, ids), eq(catalogItems.kind, "furniture")));
  if (found.length !== new Set(ids).size) throw AppError.unprocessable("A piece of this set is not furniture in the catalogue.");
}

catalogRouter.post(
  "/sets",
  requireAuth,
  requirePermission("catalog.write"),
  validate({ body: setBody }),
  asyncHandler(async (req, res) => {
    const body = req.body as z.infer<typeof setBody>;
    await checkPieces(body.items);
    const [created] = await db.insert(catalogSets).values(body).returning();
    await recordAudit({
      actor: { id: req.user!.id, email: req.user!.email },
      action: "catalog.set_created",
      entityType: "catalog_set",
      entityId: created!.id,
      requestId: req.requestId,
    });
    res.status(201).json(created);
  }),
);

catalogRouter.patch(
  "/sets/:id",
  requireAuth,
  requirePermission("catalog.write"),
  validate({ params: z.object({ id: z.string().uuid() }), body: setBody.partial() }),
  asyncHandler(async (req, res) => {
    const id = validatedParams<{ id: string }>(req).id;
    const body = req.body as Partial<z.infer<typeof setBody>>;
    await checkPieces(body.items);
    const [updated] = await db.update(catalogSets).set({ ...body, updatedAt: new Date() }).where(eq(catalogSets.id, id)).returning();
    if (!updated) throw AppError.notFound("Room set");
    await recordAudit({
      actor: { id: req.user!.id, email: req.user!.email },
      action: "catalog.set_updated",
      entityType: "catalog_set",
      entityId: id,
      requestId: req.requestId,
    });
    res.json(updated);
  }),
);

/** A set is only a shortcut — no order points at one — so it can go for good. */
catalogRouter.delete(
  "/sets/:id",
  requireAuth,
  requirePermission("catalog.write"),
  validate({ params: z.object({ id: z.string().uuid() }) }),
  asyncHandler(async (req, res) => {
    const id = validatedParams<{ id: string }>(req).id;
    const [removed] = await db.delete(catalogSets).where(eq(catalogSets.id, id)).returning({ id: catalogSets.id });
    if (!removed) throw AppError.notFound("Room set");
    await recordAudit({
      actor: { id: req.user!.id, email: req.user!.email },
      action: "catalog.set_deleted",
      entityType: "catalog_set",
      entityId: id,
      requestId: req.requestId,
    });
    res.status(204).send();
  }),
);

const money = z.string().regex(/^\d+(\.\d{1,2})?$/, "Expected a decimal amount, e.g. 45.00");

const itemBody = z.object({
  kind: z.enum(["furniture", "cleaning", "special"]),
  category: z.string().trim().min(1).max(80),
  name: z.string().trim().min(1).max(160),
  /** The name in the other languages; an empty one falls back to German. */
  nameI18n: z
    .object({ en: z.string().trim().max(160), ar: z.string().trim().max(160), tr: z.string().trim().max(160) })
    .partial()
    .transform((names) => Object.fromEntries(Object.entries(names).filter(([, value]) => value)) as Partial<Record<"en" | "ar" | "tr", string>>)
    .optional(),
  price: money.default("0"),
  disposalPrice: money.default("0"),
  assemblyPrice: money.default("0"),
  disassemblyPrice: money.default("0"),
  volumeM3: z.string().regex(/^\d+(\.\d{1,2})?$/).optional(),
  /** Furniture: the rooms the planner offers it in (no duplicates). */
  rooms: z.array(z.enum(CATALOG_ROOMS)).max(CATALOG_ROOMS.length).transform((rooms) => [...new Set(rooms)]).optional(),
  isActive: z.boolean().default(true),
  sortOrder: z.number().int().min(0).default(0),

  /**
   * The slug a quote records a special item by, and what its breakdown line is
   * built from — so it must outlive any renaming, and nothing else may carry
   * one. Lower case, because it ends up in `specialItems` keys.
   */
  code: z.string().trim().toLowerCase().regex(/^[a-z0-9][a-z0-9-]{0,39}$/, "Use lower-case letters, digits or hyphens.").optional(),
});

/**
 * A code belongs to a special item and to nothing else.
 *
 * Checked on the whole body for a create, and on a patch only when it says
 * enough to judge — a patch that renames an item must not be refused for not
 * repeating its kind.
 */
function codeMatchesKind(value: { kind?: "furniture" | "cleaning" | "special" | undefined; code?: string | undefined }): boolean {
  // A patch that does not mention the kind cannot be judged here; it is left
  // to the row it is changing.
  if (value.kind === undefined) return true;
  return value.kind === "special" || !value.code;
}

const createBody = itemBody
  .refine((value) => value.kind !== "special" || Boolean(value.code), { message: "A special item needs a code.", path: ["code"] })
  .refine(codeMatchesKind, { message: "Only a special item has a code.", path: ["code"] });

const patchBody = itemBody.partial().refine(codeMatchesKind, { message: "Only a special item has a code.", path: ["code"] });

catalogRouter.post(
  "/",
  requireAuth,
  requirePermission("catalog.write"),
  validate({ body: createBody }),
  asyncHandler(async (req, res) => {
    const [created] = await db.insert(catalogItems).values(req.body).returning();

    await recordAudit({
      actor: { id: req.user!.id, email: req.user!.email },
      action: "catalog.created",
      entityType: "catalog_item",
      entityId: created!.id,
      requestId: req.requestId,
    });

    res.status(201).json(created);
  }),
);

catalogRouter.patch(
  "/:id",
  requireAuth,
  requirePermission("catalog.write"),
  validate({ params: z.object({ id: z.string().uuid() }), body: patchBody }),
  asyncHandler(async (req, res) => {
    const id = validatedParams<{ id: string }>(req).id;

    const updated = await db.transaction(async (tx) => {
      const [before] = await tx.select().from(catalogItems).where(eq(catalogItems.id, id)).for("update");
      if (!before) throw AppError.notFound("Catalog item");
      const [saved] = await tx.update(catalogItems).set({ ...req.body, updatedAt: new Date() }).where(eq(catalogItems.id, id)).returning();
      await recordAudit({
        actor: { id: req.user!.id, email: req.user!.email },
        action: "catalog.updated",
        entityType: "catalog_item",
        entityId: id,
        entityLabel: saved!.name,
        changes: diffFields(before, req.body as Partial<typeof before>),
        requestId: req.requestId,
      }, tx);
      return saved;
    });

    res.json(updated);
  }),
);

const categoryBody = z.object({
  kind: z.enum(["furniture", "cleaning", "special"]),
  category: z.string().trim().min(1).max(80),
});

async function moveCategory(kind: "furniture" | "cleaning" | "special", from: string, to: string) {
  return db.transaction(async (tx) => {
    const moving = await tx
      .select({ id: catalogItems.id, name: catalogItems.name })
      .from(catalogItems)
      .where(and(eq(catalogItems.kind, kind), eq(catalogItems.category, from)))
      .for("update");
    if (moving.length === 0) throw AppError.notFound("Category");
    const staying = await tx
      .select({ name: catalogItems.name })
      .from(catalogItems)
      .where(and(eq(catalogItems.kind, kind), eq(catalogItems.category, to)));
    const taken = new Set(staying.map((item) => item.name.toLowerCase()));
    const clashes = moving.filter((item) => taken.has(item.name.toLowerCase())).map((item) => item.name);
    if (clashes.length) throw AppError.conflict("CONFLICT", `"${to}" already has: ${clashes.join(", ")}. Rename or retire those first.`);
    await tx
      .update(catalogItems)
      .set({ category: to, updatedAt: new Date() })
      .where(and(eq(catalogItems.kind, kind), eq(catalogItems.category, from)));
    return moving.length;
  });
}

catalogRouter.post(
  "/categories/rename",
  requireAuth,
  requirePermission("catalog.write"),
  validate({ body: categoryBody.extend({ to: z.string().trim().min(1).max(80) }) }),
  asyncHandler(async (req, res) => {
    const { kind, category, to } = req.body as z.infer<typeof categoryBody> & { to: string };
    if (category === to) {
      res.json({ moved: 0 });
      return;
    }
    const moved = await moveCategory(kind, category, to);
    await recordAudit({
      actor: { id: req.user!.id, email: req.user!.email },
      action: "catalog.category_renamed",
      entityType: "catalog_category",
      entityId: `${kind}:${category}`,
      changes: { category: { from: category, to }, items: moved },
      requestId: req.requestId,
    });
    res.json({ moved });
  }),
);

catalogRouter.post(
  "/categories/remove",
  requireAuth,
  requirePermission("catalog.write"),
  validate({ body: categoryBody.extend({ moveTo: z.string().trim().min(1).max(80).nullable() }) }),
  asyncHandler(async (req, res) => {
    const { kind, category, moveTo } = req.body as z.infer<typeof categoryBody> & { moveTo: string | null };
    let moved = 0;
    let retired = 0;
    if (moveTo && moveTo !== category) {
      moved = await moveCategory(kind, category, moveTo);
    } else {
      const rows = await db
        .update(catalogItems)
        .set({ isActive: false, updatedAt: new Date() })
        .where(and(eq(catalogItems.kind, kind), eq(catalogItems.category, category), eq(catalogItems.isActive, true)))
        .returning({ id: catalogItems.id });
      retired = rows.length;
    }
    await recordAudit({
      actor: { id: req.user!.id, email: req.user!.email },
      action: "catalog.category_removed",
      entityType: "catalog_category",
      entityId: `${kind}:${category}`,
      changes: { moveTo, moved, retired },
      requestId: req.requestId,
    });
    res.json({ moved, retired });
  }),
);

/**
 * Deactivates rather than deletes. A hard delete would orphan the item ids
 * stored inside historical quotes and orders, making old invoices
 * unreproducible.
 */
catalogRouter.delete(
  "/:id",
  requireAuth,
  requirePermission("catalog.write"),
  validate({ params: z.object({ id: z.string().uuid() }) }),
  asyncHandler(async (req, res) => {
    const id = validatedParams<{ id: string }>(req).id;

    const [updated] = await db
      .update(catalogItems)
      .set({ isActive: false, updatedAt: new Date() })
      .where(eq(catalogItems.id, id))
      .returning();

    if (!updated) throw AppError.notFound("Catalog item");

    await recordAudit({
      actor: { id: req.user!.id, email: req.user!.email },
      action: "catalog.deactivated",
      entityType: "catalog_item",
      entityId: id,
      requestId: req.requestId,
    });

    res.status(204).send();
  }),
);
