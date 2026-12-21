import {
  buildRateCard,
  calculatePrice,
  SPECIAL_PREFIX,
  formatMoney,
  parseMoney,
  requiresSecondDay,
  type CatalogItemRate,
  type DiscountRate,
  type PriceBreakdown,
  type PricingContext,
  type QuoteInput,
  type RateCard,
} from "@mon/core";
import { db, schema, type Executor } from "@mon/db";
import { and, eq, gt, isNull, lte } from "drizzle-orm";

import { AppError } from "../../lib/errors.js";
import { redis } from "../../lib/redis.js";
import { audienceAllows } from "../discounts/discounts.service.js";
import { matchZone, zoneForAddress } from "../zones/zones.service.js";

const { quotes, priceSettings, catalogItems, discountCodes, siteSettings } = schema;

/** The site setting holding the days that carry the public-holiday surcharge. */
export const HOLIDAY_DATES_KEY = "pricing.holidayDates";

/**
 * Quote creation — the server-authoritative pricing path.
 *
 * The client sends a job description and receives a persisted quote id plus a
 * breakdown. It never sends a price, and it never receives the rate card, so
 * the margin structure stays private and the total cannot be tampered with.
 */

/** Quotes expire so nobody can hold yesterday's rate card indefinitely. */
const QUOTE_TTL_MS = 14 * 24 * 60 * 60 * 1000; // 14 days

// v2: the pricing-version-2 keys; a v1 entry left in Redis is never read.
const RATE_CARD_CACHE_KEY = "ratecard:v2";
const RATE_CARD_CACHE_TTL_SECONDS = 300;

/**
 * Loads the rate card, cached in Redis.
 *
 * Pricing runs on every calculator keystroke-driven request, so re-reading 22
 * rows each time is wasteful. The cache is invalidated explicitly whenever an
 * admin edits a price, so a change takes effect immediately rather than after
 * the TTL.
 */
/** Pass the transaction when calling from inside one (see `Executor`). */
export async function loadRateCard(executor: Executor = db): Promise<RateCard> {
  // Special items are catalogue rows, and the rest of the catalogue is read
  // fresh for every quote — so these are too. Caching them here would be the
  // one place where changing a catalogue row did not take effect until a TTL
  // expired, and the dashboard would report a saved price the engine ignored.
  const specials = executor
    .select({ code: catalogItems.code, price: catalogItems.price, name: catalogItems.name })
    .from(catalogItems)
    .where(and(eq(catalogItems.kind, "special"), eq(catalogItems.isActive, true)));

  const asRows = (rows: Awaited<typeof specials>) =>
    rows
      .filter((item): item is typeof item & { code: string } => Boolean(item.code))
      .map((item) => ({ key: `${SPECIAL_PREFIX}${item.code}`, value: item.price, label: item.name }));

  const cached = await redis.get(RATE_CARD_CACHE_KEY).catch(() => null);

  if (cached) {
    const rows = (JSON.parse(cached) as { key: string; value: string; label?: string | null }[])
      // A payload written before special items moved to the catalogue still
      // carries "sp_*" rates, and a retired item would keep its price from
      // them until the entry expired. Dropping them here makes the catalogue
      // the only source, cache or no cache.
      .filter((row) => !row.key.startsWith(SPECIAL_PREFIX));

    return buildRateCard([...rows, ...asRows(await specials)]);
  }

  const rates = (
    await executor.select({ key: priceSettings.key, value: priceSettings.value, label: priceSettings.label }).from(priceSettings)
  ).filter((row) => !row.key.startsWith(SPECIAL_PREFIX));

  if (rates.length === 0) {
    throw AppError.internal("The rate card is empty. Run `pnpm seed`.");
  }

  // Only the rates are cached; the specials above are not part of the payload.
  await redis
    .set(RATE_CARD_CACHE_KEY, JSON.stringify(rates), "EX", RATE_CARD_CACHE_TTL_SECONDS)
    .catch(() => undefined);

  // Throws MissingRateError listing every absent key, rather than failing on
  // the first `undefined` deep inside an arithmetic expression.
  return buildRateCard([...rates, ...asRows(await specials)]);
}

export async function invalidateRateCardCache(): Promise<void> {
  await redis.del(RATE_CARD_CACHE_KEY).catch(() => undefined);
}

/** "2026-12-25,2027-01-01" → the dates, ignoring anything that is not a day. */
export function parseHolidayDates(value: string | null | undefined): string[] {
  return [...new Set(String(value ?? "").split(/[\s,]+/).filter((day) => /^\d{4}-\d{2}-\d{2}$/.test(day)))].sort();
}

/** "Königsallee 1, 40212 Düsseldorf" → "40212"; the last five-digit group, as the street number comes first. */
export function postcodeOf(address: string): string | undefined {
  return address.match(/\b\d{5}\b/g)?.at(-1);
}

/** The days that carry the public-holiday surcharge (Pricing › Surcharges). */
export async function loadHolidayDates(): Promise<Set<string>> {
  const [row] = await db
    .select({ value: siteSettings.value })
    .from(siteSettings)
    .where(eq(siteSettings.key, HOLIDAY_DATES_KEY))
    .limit(1);
  return new Set(parseHolidayDates(row?.value));
}

/** Active catalog rows for a service, as integer cents, keyed by id. */
async function loadCatalog(
  serviceType: QuoteInput["serviceType"],
): Promise<Map<string, CatalogItemRate>> {
  const kind = serviceType === "cleaning" ? "cleaning" : "furniture";

  const rows = await db
    .select()
    .from(catalogItems)
    .where(and(eq(catalogItems.kind, kind), eq(catalogItems.isActive, true)));

  return new Map(
    rows.map((row) => [
      row.id,
      {
        id: row.id,
        name: row.name,
        price: parseMoney(row.price),
        disposalPrice: parseMoney(row.disposalPrice),
        assemblyPrice: parseMoney(row.assemblyPrice),
        disassemblyPrice: parseMoney(row.disassemblyPrice),
        volumeM3: row.volumeM3 === null ? null : Number.parseFloat(row.volumeM3),
      },
    ]),
  );
}

/**
 * Validates a discount code against every constraint.
 *
 * The legacy app checked codes in the browser, so usage limits, validity
 * windows and minimum order values were all advisory.
 */
async function loadDiscount(code: string | undefined, email: string | undefined): Promise<(DiscountRate & { minOrderValue: number | null }) | undefined> {
  if (!code) return undefined;

  const normalized = code.trim().toUpperCase();
  const now = new Date();

  const [row] = await db
    .select()
    .from(discountCodes)
    .where(eq(discountCodes.code, normalized))
    .limit(1);

  if (!row || !row.isActive) {
    throw AppError.unprocessable("This discount code is not valid.", { reason: "DISCOUNT_INVALID" });
  }

  if (row.validFrom && row.validFrom > now) {
    throw AppError.unprocessable("This discount code is not active yet.", { reason: "DISCOUNT_NOT_YET" });
  }

  if (row.validUntil && row.validUntil < now) {
    throw AppError.unprocessable("This discount code has expired.", { reason: "DISCOUNT_EXPIRED" });
  }

  if (row.maxUses !== null && row.usedCount >= row.maxUses) {
    throw AppError.unprocessable("This discount code has reached its usage limit.", { reason: "DISCOUNT_USED_UP" });
  }

  // A code for specific customers. Without an email (a visitor not signed in)
  // the estimate still shows it; the booking enforces it with the contact email.
  if (email && !audienceAllows(row.audience, email)) {
    throw AppError.unprocessable("This discount code is not valid for this email address.", { reason: "DISCOUNT_EMAIL" });
  }

  return {
    code: row.code,
    kind: row.kind,
    value: row.kind === "percentage" ? Number.parseFloat(row.value) : parseMoney(row.value),
    minOrderValue: row.minOrderValue === null ? null : parseMoney(row.minOrderValue),
  };
}

export interface CreateQuoteResult {
  id: string;
  breakdown: PriceBreakdown;
  expiresAt: Date;
  /**
   * The quote is an estimate that a human has to confirm before it can be
   * booked. The customer sees a callback promise instead of a price.
   */
  requiresReview: boolean;
  /** Why, so the screen and the operator can both say something specific. */
  reviewReasons: string[];
}

/**
 * Jobs the engine should not price unattended.
 *
 * Each threshold is a case where the model's assumptions stop holding rather
 * than an arbitrary limit: the per-square-metre rate is calibrated on homes,
 * not warehouses; a very long move is a two-day job with an overnight the
 * engine knows nothing about; and a pile of dismantling work is the thing most
 * often underestimated from a form.
 *
 * Returning the reasons rather than a bare boolean means the operator opening
 * the quote sees what tripped it.
 */
export function reviewReasonsFor(input: QuoteInput, breakdown: PriceBreakdown): string[] {
  const reasons: string[] = [];

  if (input.calculationMethod === "area" && (input.areaSqm ?? 0) > 200) {
    reasons.push("area_above_200_sqm");
  }

  const itemCount = Object.values(input.selectedItems ?? {}).reduce((sum, n) => sum + n, 0);
  if (itemCount > 60) {
    reasons.push("more_than_60_items");
  }

  const distance = Number.parseFloat(breakdown.distanceKm ?? "0");
  if (distance > 400) {
    reasons.push("distance_above_400_km");
  }

  const dismantling =
    Object.values(input.extras.assemblyItems ?? {}).reduce((sum, n) => sum + n, 0) +
    Object.values(input.extras.disassemblyItems ?? {}).reduce((sum, n) => sum + n, 0);
  if (dismantling > 15) {
    reasons.push("extensive_assembly_work");
  }

  if (input.customerType === "business" && Number.parseFloat(breakdown.totalGross) > 8000) {
    reasons.push("large_commercial_job");
  }

  return reasons;
}

/**
 * How many working days a job takes, without saving a quote: the planner asks
 * before the customer picks a date, so a job longer than a working day is not
 * offered a day followed by a closed one (orders.service reserves the next
 * day too, and refuses when it is shut).
 */
export async function estimateJobDays(input: QuoteInput, distanceKm: number): Promise<{ estimatedHours: string; days: 1 | 2 }> {
  const [rates, catalog, holidayDates] = await Promise.all([loadRateCard(), loadCatalog(input.serviceType), loadHolidayDates()]);
  const { discountCode: _code, ...rest } = input;
  const breakdown = calculatePrice(rest, { rates, catalog, distanceKm, holidayDates });
  const hours = Number.parseFloat(breakdown.estimatedHours ?? "0") || 0;
  return { estimatedHours: hours.toFixed(2), days: requiresSecondDay(hours) ? 2 : 1 };
}

/**
 * The worked example on the pricing page: a two-room flat (60 m²), 15 km,
 * a lift on both sides, the three movers required for 18 m³. Priced by the same
 * engine and rate card as a real booking and not saved, so the page can
 * never promise a figure the booking planner does not charge.
 */
export const PRICE_EXAMPLE = { areaSqm: 60, distanceKm: 15, crewSize: 3 } as const;

/**
 * The moving rates as a customer meets them on a quote (VAT included), for
 * the pricing page's table: it used to be fixed text ("from €129", "€1.80/km
 * above 20 km", "−€25 with a lift") that the calculator never charged. A rate
 * of 0 is left out, since nothing is charged for it.
 */
export type PublicMovingRates = Partial<
  Record<"perKm" | "perFloor" | "perM3" | "perHour" | "movingMinimum" | "saturdayMoving" | "holiday" | "packingPerM3" | "parkingZone" | "transportInsurance", string>
>;

function publicMovingRates(rates: RateCard): PublicMovingRates {
  const keys = ["perKm", "perFloor", "perM3", "perHour", "movingMinimum", "saturdayMoving", "holiday", "packingPerM3", "parkingZone", "transportInsurance"] as const;
  return Object.fromEntries(keys.filter((key) => rates[key] > 0).map((key) => [key, formatMoney(rates[key])]));
}

export async function priceExample(): Promise<
  typeof PRICE_EXAMPLE & { lines: PriceBreakdown["lines"]; totalGross: string; rates: PublicMovingRates }
> {
  const [rates, catalog, holidayDates] = await Promise.all([loadRateCard(), loadCatalog("moving"), loadHolidayDates()]);
  const input: QuoteInput = {
    serviceType: "moving",
    customerType: "private",
    originAddress: "Beispiel",
    destinationAddress: "Beispiel",
    originFloor: 0,
    destinationFloor: 0,
    originHasElevator: true,
    destinationHasElevator: true,
    calculationMethod: "area",
    areaSqm: PRICE_EXAMPLE.areaSqm,
    extras: { packingService: false, parkingZone: false, transportInsurance: false },
    crewSize: PRICE_EXAMPLE.crewSize,
    secondVan: false,
  };
  const breakdown = calculatePrice(input, { rates, catalog, distanceKm: PRICE_EXAMPLE.distanceKm, holidayDates });
  return { ...PRICE_EXAMPLE, lines: breakdown.lines, totalGross: breakdown.totalGross, rates: publicMovingRates(rates) };
}

/**
 * Prices a job and persists the result.
 *
 * `userId` is optional: the calculator works without an account, and the quote
 * is adopted at signup so nothing has to be retyped.
 */
export async function createQuote(
  input: QuoteInput,
  options: { userId?: string | undefined; email?: string | undefined; distanceKm: number },
): Promise<CreateQuoteResult> {
  const [rates, catalog, discount, holidayDates, zone] = await Promise.all([
    loadRateCard(),
    loadCatalog(input.serviceType),
    loadDiscount(input.discountCode, options.email),
    loadHolidayDates(),
    // The zone the job starts in, by the postcode in the address (Service zones).
    matchZone(postcodeOf(input.originAddress), undefined).then((zone) => zone ?? zoneForAddress(input.originAddress).catch(() => null)),
  ]);

  const surcharge = zone ? parseMoney(zone.surcharge) : 0;

  const context: PricingContext = {
    rates,
    catalog,
    distanceKm: options.distanceKm,
    discount: discount ? { code: discount.code, kind: discount.kind, value: discount.value } : undefined,
    holidayDates,
    zoneSurcharge: zone && surcharge > 0 ? { name: zone.name, amount: surcharge } : undefined,
  };

  // The office's minimum order value for the code, against the price before
  // the discount (VAT included, as the customer sees it). It used to be stored
  // and never checked, so a code meant for large jobs applied to any job.
  if (discount?.minOrderValue) {
    const undiscounted = parseMoney(calculatePrice(input, { ...context, discount: undefined }).totalGross);
    if (undiscounted < discount.minOrderValue) {
      throw AppError.unprocessable("This discount code needs a larger order.", {
        reason: "DISCOUNT_MIN_ORDER",
        minOrderValue: formatMoney(discount.minOrderValue),
      });
    }
  }

  // Throws PricingError for unknown items or a missing area; the error handler
  // maps that to 422 with a machine-readable reason.
  const breakdown = calculatePrice(input, context);
  const expiresAt = new Date(Date.now() + QUOTE_TTL_MS);

  const [created] = await db
    .insert(quotes)
    .values({
      userId: options.userId ?? null,
      serviceType: input.serviceType,
      customerType: input.customerType,
      input,
      breakdown,
      netAmount: breakdown.netAmount,
      vatRate: breakdown.vatRate,
      vatAmount: breakdown.vatAmount,
      totalGross: breakdown.totalGross,
      depositAmount: breakdown.depositAmount,
      estimatedHours: breakdown.estimatedHours ?? null,
      distanceKm: options.distanceKm.toFixed(2),
      pricingVersion: breakdown.pricingVersion,
      expiresAt,
    })
    .returning({ id: quotes.id });

  if (!created) {
    throw AppError.internal("Quote could not be created.");
  }

  const reviewReasons = reviewReasonsFor(input, breakdown);

  return {
    id: created.id,
    breakdown,
    expiresAt,
    requiresReview: reviewReasons.length > 0,
    reviewReasons,
  };
}

export async function getQuote(quoteId: string) {
  const [quote] = await db.select().from(quotes).where(eq(quotes.id, quoteId)).limit(1);

  if (!quote) {
    throw AppError.notFound("Quote");
  }

  return quote;
}

/**
 * Loads a quote for conversion into an order, enforcing that it is still
 * usable. Called inside the booking transaction.
 */
export async function loadUsableQuote(
  tx: Parameters<Parameters<typeof db.transaction>[0]>[0],
  quoteId: string,
  userId: string,
) {
  const [quote] = await tx
    .select()
    .from(quotes)
    .where(eq(quotes.id, quoteId))
    // Locks the row so the same quote cannot be converted twice concurrently.
    .for("update")
    .limit(1);

  if (!quote) {
    throw AppError.notFound("Quote");
  }

  if (quote.consumedAt !== null) {
    throw AppError.conflict("QUOTE_ALREADY_USED", "This quote has already been booked.");
  }

  if (quote.expiresAt.getTime() <= Date.now()) {
    throw AppError.conflict(
      "QUOTE_EXPIRED",
      "This quote has expired. Please calculate the price again.",
    );
  }

  // An anonymous quote may be claimed by whoever books it; one already tied to
  // a user may not be booked by a different account.
  if (quote.userId !== null && quote.userId !== userId) {
    throw AppError.notFound("Quote");
  }

  return quote;
}

/** Marks a quote as consumed, inside the booking transaction. */
export async function consumeQuote(
  tx: Parameters<Parameters<typeof db.transaction>[0]>[0],
  quoteId: string,
  userId: string,
): Promise<void> {
  await tx
    .update(quotes)
    .set({ consumedAt: new Date(), userId })
    .where(eq(quotes.id, quoteId));
}

/**
 * Attaches anonymous quotes to a user after signup, so the price they just
 * calculated survives account creation.
 */
export async function adoptAnonymousQuote(quoteId: string, userId: string): Promise<void> {
  await db
    .update(quotes)
    .set({ userId })
    .where(
      and(
        eq(quotes.id, quoteId),
        isNull(quotes.userId),
        isNull(quotes.consumedAt),
        gt(quotes.expiresAt, new Date()),
      ),
    );
}

/** Housekeeping: remove expired, unconsumed quotes. */
export async function pruneExpiredQuotes(): Promise<number> {
  const deleted = await db
    .delete(quotes)
    .where(and(lte(quotes.expiresAt, new Date()), isNull(quotes.consumedAt)))
    .returning({ id: quotes.id });

  return deleted.length;
}
