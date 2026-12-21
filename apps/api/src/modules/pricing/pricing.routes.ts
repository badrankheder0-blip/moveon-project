import { db, schema } from "@mon/db";
import { asc, eq, max } from "drizzle-orm";
import { Router } from "express";
import { z } from "zod";

import { AppError } from "../../lib/errors.js";
import { asyncHandler } from "../../middleware/error-handler.js";
import { requireAuth } from "../../middleware/require-auth.js";
import { requireAnyPermission, requirePermission } from "../../middleware/require-permission.js";
import { validate, validatedParams } from "../../middleware/validate.js";
import { recordAudit } from "../audit/audit.service.js";
import { formatMoney } from "@mon/core";

import { invalidateRateCardCache, loadHolidayDates, loadRateCard, priceExample } from "../quotes/quotes.service.js";

const { priceItems, priceSettings } = schema;

export const pricingRouter: Router = Router();

/**
 * Public: the three add-on prices the booking planner prints on its
 * "Crew & extras" cards — the same amounts any quote with the add-on shows
 * as its own line, VAT included, and the largest van's load volume. Nothing
 * else of the rate card leaves the server; this is registered before the auth guard below on purpose.
 */
pricingRouter.get(
  "/addons",
  asyncHandler(async (_req, res) => {
    const rates = await loadRateCard();
    // The biggest active vehicle's load volume, for the planner's "second
    // van" advice: it used to assume 19 m³ whatever the fleet held.
    const [fleet] = await db
      .select({ largest: max(schema.vehicles.capacityM3) })
      .from(schema.vehicles)
      .where(eq(schema.vehicles.isActive, true));
    const largest = fleet?.largest ? Number.parseFloat(fleet.largest) : Number.NaN;
    res.set("Cache-Control", "public, max-age=60");
    res.json({
      transportInsurance: formatMoney(rates.transportInsurance),
      parkingZone: formatMoney(rates.parkingZone),
      packingPerM3: formatMoney(rates.packingPerM3),
      largestVanM3: Number.isFinite(largest) && largest > 0 ? largest : null,
    });
  }),
);

/**
 * Public: the pricing page's worked example, priced live (see `priceExample`).
 * Only the resulting lines leave the server, as on any quote.
 */
pricingRouter.get(
  "/example",
  asyncHandler(async (_req, res) => {
    res.set("Cache-Control", "public, max-age=300");
    res.json(await priceExample());
  }),
);

/**
 * The rate card is never public.
 *
 * In the legacy app `price_settings` was readable with the public anon key, so
 * anyone — a competitor included — could read the entire margin structure
 * straight out of the browser. It is never sent to a client now; the pricing
 * engine reads it server-side and returns only the resulting breakdown.
 *
 * Authentication is mounted here for the whole router; the capability is named
 * per route, because reading the margin structure and rewriting it are not the
 * same decision even though today the same roles hold both.
 */
pricingRouter.use(requireAuth);

pricingRouter.get(
  "/",
  requirePermission("pricing.read"),
  asyncHandler(async (_req, res) => {
    const [rates, holidays] = await Promise.all([
      db.select().from(priceSettings).orderBy(asc(priceSettings.key)),
      loadHolidayDates(),
    ]);
    res.json({ rates, holidayDates: [...holidays] });
  }),
);

pricingRouter.get(
  "/items",
  requireAnyPermission("pricing.read", "quotes.read", "payments.read"),
  asyncHandler(async (_req, res) => {
    const items = await db.select().from(priceItems).orderBy(asc(priceItems.service), asc(priceItems.group), asc(priceItems.sortOrder), asc(priceItems.name));
    res.json({ items });
  }),
);

pricingRouter.patch(
  "/:key",
  requirePermission("pricing.write"),
  validate({
    params: z.object({ key: z.string().min(1).max(80) }),
    body: z.object({
      value: z.string().regex(/^\d+(\.\d{1,2})?$/, "Expected a decimal amount."),
    }),
  }),
  asyncHandler(async (req, res) => {
    const key = validatedParams<{ key: string }>(req).key;

    const updated = await db.transaction(async (tx) => {
      const [before] = await tx.select().from(priceSettings).where(eq(priceSettings.key, key)).for("update");
      if (!before) throw AppError.notFound("Rate");
      const [saved] = await tx.update(priceSettings).set({ value: req.body.value, updatedAt: new Date(), updatedBy: req.user!.id })
        .where(eq(priceSettings.key, key)).returning();

      await recordAudit({
        actor: { id: req.user!.id, email: req.user!.email },
        action: "pricing.updated",
        entityType: "price_setting",
        entityId: key,
        changes: { value: { from: before.value, to: saved!.value } },
        ipAddress: req.ip,
        requestId: req.requestId,
      }, tx);
      return saved;
    });
    await invalidateRateCardCache();

    res.json(updated);
  }),
);
