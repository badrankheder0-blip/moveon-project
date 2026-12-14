import { Router } from "express";
import { z } from "zod";

import { asyncHandler } from "../../middleware/error-handler.js";
import { requireAuth } from "../../middleware/require-auth.js";
import { requireAnyPermission } from "../../middleware/require-permission.js";
import { validate, validatedQuery } from "../../middleware/validate.js";
import { fetchCityBoundary, fetchRegionBoundary, reverseAddress, searchAddresses, searchCities } from "../geocoding/geocoding.service.js";
import { listZones, matchZone, zoneDto, zoneForAddress } from "./zones.service.js";
import "./zones.publisher.js";

/**
 * Service zones: polygons, postcode prefixes and travel surcharges.
 *
 * Edited as drafts (domain "zones", see zones.publisher.ts); these routes
 * read the published zones only.
 */
export const zonesRouter: Router = Router();

const matchQuery = z
  .object({
    address: z.string().trim().min(2).max(300).optional(),
    postcode: z.string().trim().max(10).optional(),
    lat: z.coerce.number().min(-90).max(90).optional(),
    lng: z.coerce.number().min(-180).max(180).optional(),
    country: z.string().trim().regex(/^[A-Za-z]{2}$/).optional(),
    state: z.string().trim().regex(/^[A-Za-z]{2}-[A-Za-z0-9]{1,3}$/).optional(),
  })
  .refine((query) => Boolean(query.address || query.postcode) || (query.lat !== undefined && query.lng !== undefined), {
    message: "Send an address, postcode, or lat and lng.",
  });

/**
 * Public: the zone an address belongs to, for the website's postcode check
 * and the booking planner. `zone` is null outside every active zone; its
 * `surcharge` (euros, as a decimal string) is the travel line to add.
 */
zonesRouter.get(
  "/match",
  validate({ query: matchQuery }),
  asyncHandler(async (req, res) => {
    const { address, postcode, lat, lng, country, state } = validatedQuery<z.infer<typeof matchQuery>>(req);
    const point = lat !== undefined && lng !== undefined ? [lat, lng] as [number, number] : undefined;
    const zone = address
      ? await zoneForAddress(address)
      : (await matchZone(postcode, point, { country, state })) ?? (!point && postcode && /^\d{5}$/.test(postcode) ? await zoneForAddress(postcode) : null);
    res.json({
      zone: zone ? { id: zone.id, name: zone.name, colour: zone.colour, surcharge: zone.surcharge } : null,
    });
  }),
);

interface ServiceAreaLabel {
  kind: string;
  code: string | null;
  name: string;
}

let areaLabels: { key: string; areas: ServiceAreaLabel[] } | null = null;

const centreOf = (polygon: [number, number][]): [number, number] | null =>
  polygon.length ? [polygon.reduce((sum, [lat]) => sum + lat, 0) / polygon.length, polygon.reduce((sum, [, lng]) => sum + lng, 0) / polygon.length] : null;

async function serviceAreaLabels(): Promise<ServiceAreaLabel[]> {
  const zones = (await listZones()).filter((zone) => zone.isActive);
  const key = zones.map((zone) => `${zone.id}:${zone.updatedAt.toISOString()}`).join("|");
  if (areaLabels?.key === key) return areaLabels.areas;

  let complete = true;
  const areas: ServiceAreaLabel[] = [];
  for (const zone of zones) {
    if (zone.kind !== "custom") {
      areas.push({ kind: zone.kind, code: zone.regionCode, name: zone.name });
      continue;
    }
    const centre = centreOf(zone.polygon);
    const code = centre
      ? await reverseAddress(centre[0], centre[1])
          .then((place) => place.stateCode || null)
          .catch(() => {
            complete = false;
            return null;
          })
      : null;
    areas.push({ kind: zone.kind, code, name: zone.name });
  }
  if (complete) areaLabels = { key, areas };
  return areas;
}

zonesRouter.get(
  "/regions",
  asyncHandler(async (_req, res) => {
    res.json({ areas: await serviceAreaLabels() });
  }),
);

const boundaryQuery = z.object({
  kind: z.enum(["state", "country"]),
  code: z.string().trim().regex(/^[A-Z]{2}(-[A-Z]{2})?$/),
});

zonesRouter.get(
  "/boundary",
  requireAuth,
  requireAnyPermission("settings.write"),
  validate({ query: boundaryQuery }),
  asyncHandler(async (req, res) => {
    const { kind, code } = validatedQuery<z.infer<typeof boundaryQuery>>(req);
    res.json(await fetchRegionBoundary(kind, code));
  }),
);

const citiesQuery = z.object({
  q: z.string().trim().min(2).max(80),
  country: z.string().trim().regex(/^[A-Z]{2}$/),
  state: z.string().trim().regex(/^[A-Z]{2}-[A-Z0-9]{1,3}$/).optional(),
});

/** Towns for a zone made of several of them, in a country and (Germany) a state. */
zonesRouter.get(
  "/cities",
  requireAuth,
  requireAnyPermission("settings.write"),
  validate({ query: citiesQuery }),
  asyncHandler(async (req, res) => {
    const { q, country, state } = validatedQuery<z.infer<typeof citiesQuery>>(req);
    res.json({ results: await searchCities(q, { country, state }) });
  }),
);

const cityQuery = z.object({ ref: z.string().trim().regex(/^R\d{1,12}$/) });

zonesRouter.get(
  "/city-boundary",
  requireAuth,
  requireAnyPermission("settings.write"),
  validate({ query: cityQuery }),
  asyncHandler(async (req, res) => {
    const { ref } = validatedQuery<z.infer<typeof cityQuery>>(req);
    res.json(await fetchCityBoundary(ref));
  }),
);

const locateQuery = z.object({ q: z.string().trim().min(2).max(200) });

zonesRouter.get(
  "/locate",
  requireAuth,
  requireAnyPermission("settings.write"),
  validate({ query: locateQuery }),
  asyncHandler(async (req, res) => {
    const { q } = validatedQuery<z.infer<typeof locateQuery>>(req);
    res.json({ results: (await searchAddresses(q, { anyCountry: true })).slice(0, 3) });
  }),
);

/** Staff: every published zone. The live map draws them too. */
zonesRouter.get(
  "/",
  requireAuth,
  requireAnyPermission("settings.write", "orders.read"),
  asyncHandler(async (_req, res) => {
    const zones = await listZones();
    res.json({ zones: zones.map(zoneDto) });
  }),
);
