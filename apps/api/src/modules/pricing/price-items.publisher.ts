import { schema } from "@mon/db";
import { eq } from "drizzle-orm";
import { z } from "zod";

import { diffFields, recordAudit } from "../audit/audit.service.js";
import { registerPublisher } from "../config/publish-registry.js";

const { priceItems } = schema;

export const PRICE_ITEM_GROUPS = ["workers", "vehicles", "assembly", "fees", "other"] as const;
export const PRICE_ITEM_UNITS = ["fixed", "hour", "hour_person", "day", "km", "m3", "m2", "piece", "floor", "percent"] as const;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export const priceItemValue = z.object({
  service: z.string().regex(/^[a-z0-9][a-z0-9-]{1,39}$/),
  group: z.enum(PRICE_ITEM_GROUPS),
  name: z.string().trim().min(1, "Give the price a name.").max(120),
  amount: z.string().regex(/^\d{1,7}(\.\d{1,2})?$/, "Expected a decimal amount."),
  unit: z.enum(PRICE_ITEM_UNITS),
  note: z.string().trim().max(300).nullable(),
  isActive: z.boolean(),
  sortOrder: z.number().int().min(0).max(100_000),
});

const priceItemDraft = z.union([z.object({ deleted: z.literal(true) }), priceItemValue]);

registerPublisher("price-items", {
  permission: "pricing.write",
  schema: priceItemDraft,
  apply: async (tx, rows, actor) => {
    for (const row of rows) {
      if (!UUID.test(row.ref)) continue;
      const parsed = priceItemDraft.parse(row.value);

      if ("deleted" in parsed) {
        const removed = await tx.delete(priceItems).where(eq(priceItems.id, row.ref)).returning({ id: priceItems.id });
        if (removed.length) await recordAudit({ actor, action: "price_item.deleted", entityType: "price_item", entityId: row.ref }, tx);
        continue;
      }

      const [before] = await tx.select().from(priceItems).where(eq(priceItems.id, row.ref)).for("update");
      const values = {
        service: parsed.service,
        group: parsed.group,
        name: parsed.name,
        amount: parsed.amount,
        unit: parsed.unit,
        note: parsed.note || null,
        isActive: parsed.isActive,
        sortOrder: parsed.sortOrder,
      };

      await tx
        .insert(priceItems)
        .values({ id: row.ref, ...values })
        .onConflictDoUpdate({ target: priceItems.id, set: { ...values, updatedAt: new Date() } });

      await recordAudit(
        {
          actor,
          action: before ? "price_item.updated" : "price_item.created",
          entityType: "price_item",
          entityId: row.ref,
          changes: before ? diffFields(before, values) : values,
        },
        tx,
      );
    }
  },
});
