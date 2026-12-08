import { AppError } from "../../lib/errors.js";
import { logger } from "../../lib/logger.js";
import { geocode } from "../geocoding/geocoding.service.js";
import { listZones, pickZone, postcodeIn, type ZoneRegion, type ZoneRow } from "./zone-match.js";

export { ZONE_ENTITY, ensureDefaultZones, inBoundary, listZones, pickZone, pointInPolygon, postcodeIn, serviceCountryCodes, zoneDto, type ZoneRegion, type ZoneRow } from "./zone-match.js";

/**
 * The active zone an address falls in.
 *
 * By postcode first, and the longest matching prefix wins, so a zone for
 * "441" can sit inside one for "44". Without a postcode match, a point (the
 * address's coordinates) is tested against the drawn polygons, as the admin
 * prototype's checker does for a city.
 */
export async function matchZone(postcode: string | undefined, point: [number, number] | undefined, region?: ZoneRegion): Promise<ZoneRow | null> {
  return pickZone(await listZones(), postcode, point, region);
}

/** Resolves a verified address against the same published zones as the map. */
export async function zoneForAddress(address: string): Promise<ZoneRow | null> {
  if (!address.trim()) return null;
  try {
    const found = await geocode(address);
    return matchZone(found.postcode || postcodeIn(found.displayName), [found.latitude, found.longitude], { country: found.countryCode, state: found.stateCode });
  } catch (error) {
    if (error instanceof AppError && error.statusCode === 422) return null;
    logger.warn({ err: error }, "Service-area check: the address could not be located");
    throw new AppError("SERVICE_UNAVAILABLE", 503, "We could not check the address right now. Please try again in a moment.");
  }
}

/** The refusal every booking path gives for an address outside the service areas. */
export function outsideServiceArea(address: string): AppError {
  return new AppError("OUTSIDE_SERVICE_AREA", 422, "Sorry, we don't serve this area yet.", { address });
}

/**
 * Every address of a job must lie in a service area — pickup and
 * destination alike. Returns the zone of each, in the order given; refuses
 * with `OUTSIDE_SERVICE_AREA` at the first one outside.
 */
export async function assertServedAddresses(addresses: readonly string[]): Promise<ZoneRow[]> {
  const zones: ZoneRow[] = [];
  for (const address of addresses) {
    const zone = await zoneForAddress(address);
    if (!zone) throw outsideServiceArea(address);
    zones.push(zone);
  }
  return zones;
}
