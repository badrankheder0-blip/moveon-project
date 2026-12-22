import { DISPOSAL_KINDS, WINDOW_TYPES } from "@mon/core";
import { z } from "zod";
import { PLAIN_ADDRESS, calendarDay, isPlainAddress } from "../../lib/schemas.js";

const STREET_NUMBER = "Please give the street and house number, not just the town.";

/** A digit besides the five-digit postcode: the house number. */
const hasHouseNumber = (text: string) => /\d/.test(text.replace(/\b\d{5}\b/g, ""));

/** A whole number of windows or items. */
const count = z.number().int().min(0).max(150);

/** Mirrors core's QuoteInput. Validated here so no unchecked field reaches pricing. */
export const quoteInputSchema = z.object({
  serviceType: z.enum(["moving", "disposal", "cleaning"]),
  customerType: z.enum(["private", "business"]).default("private"),

  // A house number, so a town alone ("Düsseldorf") or a postcode and town
  // ("58095 Hagen") cannot become an order. Same rule as the planner's
  // hasHouseNumber.
  originAddress: z.string().trim().min(5).max(300).refine(hasHouseNumber, STREET_NUMBER).refine(isPlainAddress, PLAIN_ADDRESS),
  destinationAddress: z.string().trim().min(5).max(300).refine(hasHouseNumber, STREET_NUMBER).refine(isPlainAddress, PLAIN_ADDRESS).optional(),
  originFloor: z.number().int().min(0).max(20).default(0),
  destinationFloor: z.number().int().min(0).max(20).default(0),
  originHasElevator: z.boolean().default(false),
  destinationHasElevator: z.boolean().default(false),

  calculationMethod: z.enum(["area", "items"]),
  areaSqm: z.number().int().positive().max(2000).optional(),
  selectedItems: z.record(z.string().uuid(), z.number().int().min(0).max(999)).optional(),

  extras: z
    .object({
      packingService: z.boolean().default(false),
      parkingZone: z.boolean().default(false),
      transportInsurance: z.boolean().default(false),
      assemblyItems: z.record(z.string().uuid(), z.number().int().min(0).max(999)).optional(),
      disassemblyItems: z.record(z.string().uuid(), z.number().int().min(0).max(999)).optional(),
    })
    .prefault({}),

  crewSize: z.union([z.literal(2), z.literal(3)]).default(2),
  secondVan: z.boolean().default(false),

  windows: z.object(Object.fromEntries(WINDOW_TYPES.map((type) => [type, count]))).partial().optional(),
  /** A clearance by kind → pieces, at the all-inclusive rates. */
  disposalCounts: z.object(Object.fromEntries(DISPOSAL_KINDS.map((kind) => [kind, count]))).partial().optional(),
  /**
   * Catalogue code → how many. Open-ended because the dashboard adds these;
   * the engine ignores a code the catalogue no longer has, so an unknown one
   * is accepted and priced at nothing rather than refused — a stale tab must
   * not fail, and a made-up code cannot invent a price.
   */
  specialItems: z.record(z.string().regex(/^[a-z0-9][a-z0-9-]{0,39}$/), count).optional(),

  scheduledDate: calendarDay.optional(),
  discountCode: z.string().trim().max(40).optional(),
})
  // A price cannot be produced without a scope, and the two methods need
  // different fields — caught here rather than deep inside the engine.
  // A windows-only cleaning is priced from its windows and has no floor area.
  .refine(
    (v) =>
      v.calculationMethod !== "area" ||
      v.areaSqm !== undefined ||
      (v.serviceType === "cleaning" && Object.values(v.windows ?? {}).some((n) => (n ?? 0) > 0)),
    { message: "areaSqm is required when calculationMethod is 'area'.", path: ["areaSqm"] },
  )
  .refine(
    (v) =>
      v.calculationMethod !== "items" ||
      Object.values(v.selectedItems ?? {}).some((q) => q > 0) ||
      (v.serviceType === "disposal" && Object.values(v.disposalCounts ?? {}).some((n) => (n ?? 0) > 0)),
    { message: "At least one item must be selected.", path: ["selectedItems"] },
  )
  .refine((v) => v.serviceType !== "moving" || v.destinationAddress !== undefined, {
    message: "destinationAddress is required for a move.",
    path: ["destinationAddress"],
  });

export const createQuoteSchema = z.object({ input: quoteInputSchema });
