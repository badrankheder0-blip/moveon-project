/**
 * Types for the `jsonb` columns.
 *
 * Drizzle's `.$type<T>()` only asserts a shape at compile time, so these are
 * mirrored by Zod schemas in `@mon/core` and validated at every
 * boundary where the data enters the system.
 */

/**
 * The kinds of window and glass a cleaning counts, covering what German homes
 * and shops have: from the small bathroom window to the glass front, the roof
 * window, round and arched shapes, shop windows and conservatories.
 * "standard" is the ordinary two-casement window (the key predates the others).
 */
export const WINDOW_TYPES = [
  "small",
  "single",
  "standard",
  "triple",
  "muntin",
  "floor",
  "patio",
  "glassDoor",
  "large",
  "roof",
  "special",
  "shop",
  "conservatory",
] as const;
export type WindowType = (typeof WINDOW_TYPES)[number];

/** Window kinds the team prices after a look (on request); the others have a price per piece. */
export const QUOTED_WINDOW_TYPES = ["large", "roof", "special", "shop", "conservatory"] as const satisfies readonly WindowType[];
export const PRICED_WINDOW_TYPES = WINDOW_TYPES.filter(
  (type) => !(QUOTED_WINDOW_TYPES as readonly WindowType[]).includes(type),
) as readonly WindowType[];

/** The price_settings key of each window kind. */
export const WINDOW_RATE_KEY = {
  small: "win_small",
  single: "win_single",
  standard: "win_standard",
  triple: "win_triple",
  muntin: "win_muntin",
  floor: "win_floor",
  patio: "win_patio",
  glassDoor: "win_glass_door",
  large: "win_large",
  roof: "win_roof",
  special: "win_special",
  shop: "win_shop",
  conservatory: "win_conservatory",
} as const satisfies Record<WindowType, string>;

/** What a clearance takes away, as the planner asks for it. */
export const DISPOSAL_KINDS = ["largeFurniture", "smallFurniture", "largeElectronics", "smallElectronics"] as const;
export type DisposalKind = (typeof DISPOSAL_KINDS)[number];

/** Items a move handles with extra care, each with its own per-item rate. */
export interface QuoteInput {
  serviceType: "moving" | "disposal" | "cleaning";
  customerType: "private" | "business";

  originAddress: string;
  destinationAddress?: string;
  originFloor: number;
  destinationFloor: number;
  originHasElevator: boolean;
  destinationHasElevator: boolean;

  calculationMethod: "area" | "items";
  areaSqm?: number;
  /** Catalog item id → quantity. */
  selectedItems?: Record<string, number>;

  extras: {
    packingService: boolean;
    parkingZone: boolean;
    transportInsurance: boolean;
    /** Catalog item id → quantity, for assembly/disassembly. */
    assemblyItems?: Record<string, number>;
    disassemblyItems?: Record<string, number>;
  };

  crewSize: 2 | 3;
  secondVan: boolean;

  /**
   * A clearance by kind → how many pieces, each at an all-inclusive price
   * (carrying, transport, disposal fees). Priced instead of catalogue items.
   */
  disposalCounts?: Partial<Record<DisposalKind, number>>;
  /** Windows to clean, by type (cleaning). Large glass and roof windows are quoted when their rate is 0. */
  windows?: Partial<Record<WindowType, number>>;
  /**
   * Items that need extra handling on a move: catalogue code → how many.
   *
   * The codes are rows of `catalog_items` with kind "special", which the
   * dashboard adds to — so this is an open map rather than a fixed six.
   */
  specialItems?: Record<string, number>;

  /** ISO calendar day, e.g. "2026-07-15". Never a timestamp. */
  scheduledDate?: string;
  discountCode?: string;
}

/** A single priced line in the breakdown. */
export interface PriceLine {
  /** Stable key for translation, e.g. "line.base_rate". */
  key: string;
  /** Amount in EUR, exact to the cent, as a decimal string. */
  amount: string;
  /** Structured values the frontend interpolates into the translated label. */
  params?: Record<string, string | number>;
}

export interface PriceBreakdown {
  lines: PriceLine[];
  netAmount: string;
  vatRate: string;
  vatAmount: string;
  totalGross: string;
  depositAmount: string;
  /** Set when the minimum order value raised the total. */
  minimumApplied?: boolean;
  estimatedHours?: string;
  distanceKm?: string;
  pricingVersion: number;
  /** When the server produced this, for audit and dispute handling. */
  computedAt: string;
}
