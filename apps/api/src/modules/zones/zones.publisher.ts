import { isGermanStateCode, isServiceCountryCode } from "@mon/core";
import { schema } from "@mon/db";
import { eq } from "drizzle-orm";
import { z } from "zod";

import { diffFields, recordAudit } from "../audit/audit.service.js";
import { registerPublisher } from "../config/publish-registry.js";
import { feedRoom, publishToMany } from "../../realtime/gateway.js";
import { ZONE_ENTITY } from "./zones.service.js";

const { serviceZones, teams } = schema;

/**
 * Zones are drafted whole. Draft ref = the zone's id, or "new:<uuid>" for a
 * zone drawn since the last publish (the uuid becomes its id, so the
 * dashboard can keep editing it before and after publishing); value = the
 * zone, or `{ deleted: true }`.
 */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const corner = z.tuple([z.number().min(-90).max(90), z.number().min(-180).max(180)]);

const ring = z.array(corner).min(3).max(20_000);
const boundary = z
  .array(z.array(ring).min(1).max(200))
  .min(1)
  .max(500)
  .refine((polygons) => polygons.flat(2).length <= 60_000, "The boundary has too many points.");

export const zoneValue = z.object({
  name: z.string().trim().min(1).max(80),
  kind: z.enum(["custom", "cities", "state", "country"]).default("custom"),
  /** A zone of several towns: which ones (their boundaries make `boundary`). */
  places: z.array(z.object({ ref: z.string().regex(/^R\d{1,12}$/), name: z.string().trim().min(1).max(120), area: z.string().trim().max(120).optional() })).max(100).optional(),
  regionCode: z.string().trim().max(10).nullable().optional(),
  boundary: boundary.nullable().optional(),
  colour: z.string().regex(/^#[0-9a-fA-F]{6}$/),
  polygon: z.array(corner).max(200),
  postcodePrefixes: z.array(z.string().regex(/^\d{1,5}$/)).max(60),
  surcharge: z.string().regex(/^\d{1,6}(\.\d{1,2})?$/, "Expected a decimal amount."),
  /**
   * The team responsible for the area: new orders inside it go to this team
   * only. Null for none. Absent in drafts saved before teams were linked, which
   * keeps whatever team the zone already has.
   */
  teamId: z.string().uuid().nullable().optional(),
  isActive: z.boolean(),
  sortOrder: z.number().int().min(0).max(10_000),
});

const checkedZone = zoneValue.superRefine((zone, context) => {
  if (zone.kind === "custom") return;
  const code = zone.regionCode ?? "";
  if (zone.kind === "cities") {
    // Its state (Germany) or its country, for the labels; the towns decide.
    if (code && !isGermanStateCode(code) && !isServiceCountryCode(code)) context.addIssue({ code: z.ZodIssueCode.custom, path: ["regionCode"], message: "Choose a German state or a country from the list." });
    if (!zone.places?.length) context.addIssue({ code: z.ZodIssueCode.custom, path: ["places"], message: "Choose at least one town." });
    if (!zone.boundary?.length) context.addIssue({ code: z.ZodIssueCode.custom, path: ["boundary"], message: "The towns' boundaries are missing." });
    return;
  }
  const known = zone.kind === "state" ? isGermanStateCode(code) : isServiceCountryCode(code);
  if (!known) context.addIssue({ code: z.ZodIssueCode.custom, path: ["regionCode"], message: "Choose a German state or a country from the list." });
  if (!zone.boundary?.length) context.addIssue({ code: z.ZodIssueCode.custom, path: ["boundary"], message: "The region's boundary is missing." });
});

const zoneDraft = z.union([z.object({ deleted: z.literal(true) }), checkedZone]);

export function zoneIdOf(ref: string): string | null {
  const id = ref.startsWith("new:") ? ref.slice(4) : ref;
  return UUID.test(id) ? id.toLowerCase() : null;
}

registerPublisher("zones", {
  permission: "settings.write",
  schema: zoneDraft,
  apply: async (tx, rows, actor) => {
    for (const row of rows) {
      const id = zoneIdOf(row.ref);
      if (!id) continue;
      const parsed = zoneDraft.parse(row.value);

      if ("deleted" in parsed) {
        const removed = await tx.delete(serviceZones).where(eq(serviceZones.id, id)).returning({ name: serviceZones.name });
        if (removed.length) await recordAudit({ actor, action: "zone.deleted", entityType: ZONE_ENTITY, entityId: id, changes: { name: removed[0]!.name } }, tx);
        continue;
      }

      // A team deleted since the draft was saved is dropped rather than
      // failing the whole publish on its foreign key.
      let teamId: string | null | undefined = parsed.teamId;
      if (teamId) {
        const [team] = await tx.select({ id: teams.id, name: teams.name }).from(teams).where(eq(teams.id, teamId)).limit(1);
        teamId = team ? team.id : null;
      }

      const [before] = await tx.select().from(serviceZones).where(eq(serviceZones.id, id)).for("update");
      const values = {
        name: parsed.name,
        colour: parsed.colour.toLowerCase(),
        kind: parsed.kind,
        regionCode: parsed.kind === "custom" ? null : (parsed.regionCode ?? null),
        boundary: parsed.kind === "custom" ? null : (parsed.boundary ?? null),
        places: parsed.kind === "cities" ? (parsed.places ?? []).map((place) => ({ ref: place.ref, name: place.name, ...(place.area ? { area: place.area } : {}) })) : [],
        polygon: parsed.kind === "custom" ? (parsed.polygon as [number, number][]) : [],
        postcodePrefixes: parsed.kind === "custom" ? [...new Set(parsed.postcodePrefixes)] : [],
        surcharge: parsed.surcharge,
        ...(teamId !== undefined ? { teamId } : {}),
        isActive: parsed.isActive,
        sortOrder: parsed.sortOrder,
      };

      const { boundary: _boundary, ...auditValues } = values;
      await tx
        .insert(serviceZones)
        .values({ id, ...values })
        .onConflictDoUpdate({ target: serviceZones.id, set: { ...values, updatedAt: new Date() } });

      await recordAudit(
        {
          actor,
          action: before ? "zone.updated" : "zone.created",
          entityType: ZONE_ENTITY,
          entityId: id,
          entityLabel: values.name,
          changes: {
            ...(before ? diffFields(before, auditValues) : auditValues),
            ...(values.boundary || before?.boundary ? { boundaryPoints: values.boundary ? values.boundary.flat(2).length : 0 } : {}),
          },
        },
        tx,
      );
    }
  },
  afterPublish: () => publishToMany([feedRoom("orders.read"), feedRoom("settings.write")], "zone.changed", {}),
});
