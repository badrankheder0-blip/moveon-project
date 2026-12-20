import { env } from "@mon/config";
import { publicHolidaysForRange, type FaqCategory } from "@mon/core";

import { KNOWLEDGE } from "./knowledge-seed.js";
import { CONTENT_DEFAULTS, SETTING_DEFAULTS } from "./site-defaults.js";
import argon2 from "argon2";
import { eq } from "drizzle-orm";

import { db, closeDatabase } from "./client.js";
import * as schema from "./schema/index.js";
import { CATALOG_NAMES } from "./catalog-names.js";
import { DEFAULT_CATALOG_SETS } from "./catalog-sets.js";
import type { CatalogRoom } from "./schema/catalog.js";

/**
 * Seeds reference data: the rate card, the service catalog, capacity rules,
 * public holidays, discount codes and the FAQ — plus one admin account.
 *
 * Idempotent. Every insert uses `onConflictDoNothing`, so running it twice is
 * safe and it can be used to top up a database after adding a new rate key.
 *
 * Customer and order data is deliberately NOT seeded: this database starts
 * empty by design.
 */

const {
  priceSettings, catalogItems, catalogSets, capacityConfig, blockedDays,
  discountCodes, faqEntries, users, knowledgeEntries,
  siteSettings, contentBlocks, teams, vehicles,
} = schema;

/**
 * The rate card (pricing version 2): the admin prototype's Pricing screen and
 * defaults, every amount VAT included. Every key in core's RATE_KEYS must
 * appear here. Migration 0012 brings an existing database to the same keys.
 */
const RATE_CARD = [
  // Moving
  ["km", "Distance", "1.90", "EUR"],
  ["m3", "Transport volume", "14.00", "EUR"],
  ["hour", "Mover, per hour", "32.00", "EUR"],
  ["floor_move", "Stairs without elevator", "15.00", "EUR"],
  ["floor_large", "Large items by stairs", "8.00", "EUR"],
  ["pack", "Packing service", "8.00", "EUR"],
  ["move_min", "Minimum moving order", "0.00", "EUR"],

  // Cleaning
  ["clean_m2", "Moving clean", "4.90", "EUR"],
  ["clean_min", "Minimum cleaning order", "99.00", "EUR"],

  // Windows (0 = priced by the team on request)
  ["win_small", "Small window (bathroom, WC, cellar)", "8.00", "EUR"],
  ["win_single", "Window, one casement", "10.00", "EUR"],
  ["win_standard", "Window, two casements", "11.00", "EUR"],
  ["win_triple", "Window, three casements / wide", "15.00", "EUR"],
  ["win_muntin", "Window with glazing bars", "16.00", "EUR"],
  ["win_floor", "Floor-length window / French balcony", "13.00", "EUR"],
  ["win_patio", "Balcony / patio door", "12.00", "EUR"],
  ["win_glass_door", "Door with glass", "9.00", "EUR"],
  ["win_large", "Glass front / lift-and-slide door", "0.00", "EUR"],
  ["win_roof", "Roof window / skylight", "0.00", "EUR"],
  ["win_special", "Special shape (round, arched, triangular)", "0.00", "EUR"],
  ["win_shop", "Shop window", "0.00", "EUR"],
  ["win_conservatory", "Conservatory / glass roof", "0.00", "EUR"],

  // Clearance, per piece, all-inclusive (carrying, transport, disposal fees)
  ["disp_large_furniture", "Clearance: large furniture", "45.00", "EUR"],
  ["disp_small_furniture", "Clearance: small furniture", "20.00", "EUR"],
  ["disp_large_electronics", "Clearance: large appliances & electronics", "40.00", "EUR"],
  ["disp_small_electronics", "Clearance: small electronics", "10.00", "EUR"],
  ["disp_min", "Minimum clearance order", "99.00", "EUR"],

  // Dismantling & assembly, per piece
  ["asm_dis", "Dismantling", "10.00", "EUR"],
  ["asm_re", "Assembly", "12.00", "EUR"],
  ["asm_both", "Dismantling + assembly", "20.00", "EUR"],

  // Special items, per item

  // Surcharges, per job
  ["sat_move", "Saturday · moving", "50.00", "EUR"],
  ["sat_other", "Saturday · cleaning & renovation", "40.00", "EUR"],
  ["holiday", "Public holiday", "60.00", "EUR"],

  // Special items are no longer rates: they are catalogue rows of kind
  // "special" (see CATALOG below), so the office can add and rename them.

  // Add-ons, flat
  ["parking_zone", "Halteverbotszone", "95.00", "EUR"],
  ["transport_insurance", "Transport insurance", "45.00", "EUR"],

  // Terms
  ["vat_percent", "Mehrwertsteuer", "19.00", "PERCENT"],
  ["deposit_percent", "Anzahlung", "20.00", "PERCENT"],
] as const;

/** A representative catalog. Real inventories are managed in the admin panel. */
const CATALOG: ReadonlyArray<{
  kind: "furniture" | "cleaning" | "special";
  category: string;
  name: string;
  code?: string;
  price: string;
  disposalPrice: string;
  assemblyPrice: string;
  disassemblyPrice: string;
  volumeM3: string;
}> = [
  // Living room
  f("Wohnzimmer", "Sofa (2-Sitzer)", "45.00", "55.00", "0", "0", "1.80"),
  f("Wohnzimmer", "Sofa (3-Sitzer)", "60.00", "75.00", "0", "0", "2.60"),
  f("Wohnzimmer", "Sessel", "25.00", "30.00", "0", "0", "0.90"),
  f("Wohnzimmer", "Couchtisch", "18.00", "22.00", "15.00", "15.00", "0.40"),
  f("Wohnzimmer", "TV-Schrank", "35.00", "45.00", "30.00", "30.00", "1.10"),
  f("Wohnzimmer", "Bücherregal", "30.00", "38.00", "35.00", "35.00", "1.00"),

  // Bedroom
  f("Schlafzimmer", "Bett (Einzel)", "40.00", "50.00", "45.00", "45.00", "1.40"),
  f("Schlafzimmer", "Bett (Doppel)", "65.00", "80.00", "70.00", "70.00", "2.40"),
  f("Schlafzimmer", "Matratze", "20.00", "28.00", "0", "0", "0.60"),
  f("Schlafzimmer", "Kleiderschrank (2-türig)", "70.00", "90.00", "80.00", "80.00", "2.20"),
  f("Schlafzimmer", "Kleiderschrank (4-türig)", "120.00", "150.00", "140.00", "140.00", "4.00"),
  f("Schlafzimmer", "Kommode", "30.00", "38.00", "25.00", "25.00", "0.80"),

  // Kitchen
  f("Küche", "Küchenzeile (komplett)", "220.00", "280.00", "320.00", "320.00", "5.00"),
  f("Küche", "Kühlschrank", "55.00", "70.00", "0", "0", "1.20"),
  f("Küche", "Waschmaschine", "60.00", "75.00", "0", "0", "1.00"),
  f("Küche", "Geschirrspüler", "50.00", "65.00", "0", "0", "0.90"),
  f("Küche", "Esstisch", "40.00", "50.00", "35.00", "35.00", "1.20"),
  f("Küche", "Stuhl", "8.00", "12.00", "0", "0", "0.25"),

  // Office
  f("Büro", "Schreibtisch", "38.00", "48.00", "40.00", "40.00", "1.10"),
  f("Büro", "Bürostuhl", "18.00", "25.00", "0", "0", "0.50"),
  f("Büro", "Aktenschrank", "45.00", "58.00", "35.00", "35.00", "1.30"),

  // Boxes and misc
  f("Sonstiges", "Umzugskarton", "4.50", "6.00", "0", "0", "0.12"),
  f("Sonstiges", "Fahrrad", "22.00", "30.00", "0", "0", "0.70"),
  f("Sonstiges", "Waschbecken / Sanitär", "35.00", "45.00", "0", "0", "0.60"),

  // Cleaning scope items
  c("Reinigung", "Badezimmer", "65.00", "0.00"),
  c("Reinigung", "Küche (Grundreinigung)", "95.00", "0.00"),
  c("Reinigung", "Zimmer", "45.00", "0.00"),
  c("Reinigung", "Fenster (pro Stück)", "12.00", "0.00"),
  c("Reinigung", "Keller / Dachboden", "70.00", "0.00"),

  // Items that need extra handling on a move, priced per piece. `code` is what
  // a quote records and what the breakdown line is built from, so it outlives
  // any renaming of the item.
  sp("piano", "Klavier / Flügel", "150.00"),
  sp("safe", "Tresor", "120.00"),
  sp("aquarium", "Aquarium / Terrarium", "90.00"),
  sp("gym", "Fitnessgerät", "60.00"),
  sp("heavy", "Sehr schwerer Gegenstand (über 100 kg)", "80.00"),
  sp("artwork", "Kunstwerk / Spiegel", "25.00"),
];

const FAQ: ReadonlyArray<{
  locale: string;
  category: FaqCategory;
  question: string;
  answer: string;
}> = [
  {
    locale: "de",
    category: "billing",
    question: "Wie berechnet sich der Preis?",
    answer:
      "Der Preis setzt sich aus der Leistung, dem Umfang (Fläche oder einzelne Möbel), den Etagen " +
      "ohne Aufzug, der Entfernung und den gewählten Zusatzleistungen zusammen. Im Buchungsplaner " +
      "sehen Sie jede Position mit ihrem Betrag, bevor Sie buchen.",
  },
  {
    locale: "de",
    category: "booking",
    question: "Brauche ich ein Konto?",
    answer:
      "Zum Planen und für den Preis nicht. Erst zum Buchen legen Sie ein kostenloses Konto an – " +
      "direkt im letzten Schritt; Ihre Angaben bleiben dabei erhalten.",
  },
  {
    locale: "de",
    category: "booking",
    question: "Bis wann kann ich kostenlos stornieren?",
    answer:
      "Bis {{cancel.hours}} Stunden vor dem Termin stornieren Sie kostenlos. Danach beträgt die Stornogebühr {{cancel.fee}}.",
  },
  {
    locale: "de",
    category: "general",
    question: "In welchem Gebiet sind Sie tätig?",
    answer:
      "Unsere Einsatzgebiete: {{zones.list}}. Alle Adressen einer Buchung – bei einem Umzug auch " +
      "das Ziel – müssen in einem dieser Gebiete liegen.",
  },
];

async function main(): Promise<void> {
  console.log("Seeding reference data…\n");

  // ── Rate card ──
  await db
    .insert(priceSettings)
    .values(
      RATE_CARD.map(([key, label, value, unit]) => ({ key, label, value, unit })),
    )
    .onConflictDoNothing();
  console.log(`  price_settings   ${RATE_CARD.length} rates`);

  // ── Catalog ──
  // The rooms the planner offers each piece in, including the rooms migration
  // 0049 added: its update runs before the seed on a new database and finds
  // no pieces yet, so they are written here. Migration 0048 adds the other
  // standard pieces of each room on its own.
  const everywhere: CatalogRoom[] = ["living",  "bedroom",  "kids",  "guest",  "office",  "kitchen",  "dining",  "bathroom",  "wc",  "hallway",  "dressing",  "storage",  "utility",  "cellar",  "attic",  "hobby",  "balcony",  "garden",  "garage",  "other"];
  const SEED_ROOMS: Record<string, CatalogRoom[]> = {
    "Sofa (2-Sitzer)": ["living"], "Sofa (3-Sitzer)": ["living"], Sessel: ["living", "bedroom", "guest", "hobby"], Couchtisch: ["living"], "TV-Schrank": ["living"],
    Bücherregal: ["living", "office", "kids", "guest", "hobby", "attic"],
    "Bett (Einzel)": ["bedroom", "kids", "guest"], "Bett (Doppel)": ["bedroom", "guest"], Matratze: ["bedroom", "kids", "guest", "attic"],
    "Kleiderschrank (2-türig)": ["bedroom", "kids", "guest", "dressing"], "Kleiderschrank (4-türig)": ["bedroom", "dressing"], Kommode: ["bedroom", "kids", "hallway", "guest", "dressing"],
    "Küchenzeile (komplett)": ["kitchen"], Kühlschrank: ["kitchen"], Geschirrspüler: ["kitchen"], Waschmaschine: ["kitchen", "bathroom", "cellar", "utility"],
    Esstisch: ["kitchen", "dining"], Stuhl: ["kitchen", "dining", "office"],
    Schreibtisch: ["office", "kids", "guest"], Bürostuhl: ["office", "kids"], Aktenschrank: ["office"],
    Umzugskarton: everywhere, Fahrrad: ["cellar", "garage", "balcony", "hallway", "garden"], "Waschbecken / Sanitär": ["bathroom", "wc"],
  };
  await db
    .insert(catalogItems)
    .values(CATALOG.map((item, index) => ({
      ...item,
      sortOrder: index,
      ...(item.kind === "furniture" && SEED_ROOMS[item.name] ? { rooms: SEED_ROOMS[item.name] } : {}),
      ...(CATALOG_NAMES[item.name] ? { nameI18n: CATALOG_NAMES[item.name] } : {}),
    })))
    // Named target, not a bare "do nothing": the uniqueness that makes this
    // idempotent is (kind, category, name), and without naming it the clause
    // matched nothing and seeded a duplicate catalogue on every run.
    .onConflictDoNothing({ target: [catalogItems.kind, catalogItems.category, catalogItems.name] });
  console.log(`  catalog_items    ${CATALOG.length} items`);

  // ── Room sets ──
  // Migration 0051 creates them, but on a fresh database it runs before this
  // seed, when there is no furniture yet to point at: fill in the pieces of
  // any set still empty, and add the ones missing.
  const furniture = await db.select({ id: catalogItems.id, name: catalogItems.name }).from(catalogItems).where(eq(catalogItems.kind, "furniture"));
  const idOf = new Map(furniture.map((item) => [item.name, item.id]));
  const existingSets = await db.select().from(catalogSets);
  let filled = 0;
  for (const [index, preset] of DEFAULT_CATALOG_SETS.entries()) {
    const items = preset.pieces.flatMap(([name, count]) => (idOf.has(name) ? [{ catalogId: idOf.get(name)!, count }] : []));
    const found = existingSets.find((row) => row.room === preset.room && row.name === preset.name);
    if (!found) {
      await db.insert(catalogSets).values({ room: preset.room as CatalogRoom, name: preset.name, nameI18n: preset.nameI18n, items, sortOrder: index });
      filled++;
    } else if (found.items.length === 0 && items.length) {
      await db.update(catalogSets).set({ items, updatedAt: new Date() }).where(eq(catalogSets.id, found.id));
      filled++;
    }
  }
  console.log(`  catalog_sets     ${DEFAULT_CATALOG_SETS.length} sets (${filled} filled in)`);

  // ── Capacity ──
  await db
    .insert(capacityConfig)
    .values({
      id: "default",
      maxCapacityPerDay: 2,
      closedWeekday: 0, // Sunday
      bookingHorizonDays: 180,
      minLeadTimeHours: 48,
    })
    .onConflictDoNothing();
  console.log("  capacity_config  1 row (2 jobs/day, closed Sundays)");

  // ── Public holidays ──
  // Generated rather than hardcoded, so no year silently becomes bookable.
  const currentYear = new Date().getUTCFullYear();
  const holidays = publicHolidaysForRange(currentYear, currentYear + 5);

  await db
    .insert(blockedDays)
    .values(
      holidays.map((holiday) => ({
        day: holiday.date,
        reason: holiday.name,
        isPublicHoliday: true,
      })),
    )
    .onConflictDoNothing();
  console.log(
    `  blocked_days     ${holidays.length} public holidays (${currentYear}-${currentYear + 5})`,
  );

  // ── Discount codes ──
  await db
    .insert(discountCodes)
    .values([
      { code: "WILLKOMMEN10", kind: "percentage", value: "10.00", maxUses: 500 },
      { code: "STAMMKUNDE", kind: "percentage", value: "7.50", maxUses: null },
      { code: "SOMMER50", kind: "fixed", value: "50.00", maxUses: 200, minOrderValue: "400.00" },
    ])
    .onConflictDoNothing();
  console.log("  discount_codes   3 codes");

  // ── FAQ ──
  await db
    .insert(faqEntries)
    .values(FAQ.map((entry, index) => ({ ...entry, sortOrder: index })))
    .onConflictDoNothing();
  console.log(`  faq_entries      ${FAQ.length} entries`);

  // ── Assistant knowledge base ──
  // One row per intent per locale, so the assistant answers in the customer's
  // language from content the company actually wrote.
  const knowledgeRows = KNOWLEDGE.flatMap((entry) =>
    (Object.keys(entry.translations) as Array<keyof typeof entry.translations>).map((locale) => ({
      locale,
      intent: entry.intent,
      priority: entry.priority,
      keywords: entry.translations[locale].keywords,
      question: entry.translations[locale].question,
      answer: entry.translations[locale].answer,
    })),
  );

  await db.insert(knowledgeEntries).values(knowledgeRows).onConflictDoNothing();
  console.log(
    `  knowledge        ${knowledgeRows.length} entries (${KNOWLEDGE.length} intents × 4 locales)`,
  );

  // ── Days that carry the public-holiday surcharge (Pricing › Surcharges) ──
  // The admin prototype's defaults; the office edits the list.
  await db
    .insert(siteSettings)
    .values({
      key: "pricing.holidayDates",
      value: "2026-11-01,2026-12-25,2026-12-26,2027-01-01",
      group: "pricing",
      kind: "text",
      label: "Public holiday dates",
    })
    .onConflictDoNothing();

  // ── Crews and fleet ──
  // The admin prototype's defaults; only into empty tables, since a team or
  // a vehicle has no natural key to conflict on.
  if ((await db.select({ id: teams.id }).from(teams).limit(1)).length === 0) {
    await db.insert(teams).values([
      { name: "Team A", area: "Köln", sortOrder: 0 },
      { name: "Team B", area: "Düsseldorf", sortOrder: 1, colour: "#252b28" },
      { name: "Team C", area: "Ruhrgebiet", sortOrder: 2, colour: "#3f705a" },
    ]);
    console.log("  teams            3 teams");
  }
  if ((await db.select({ id: vehicles.id }).from(vehicles).limit(1)).length === 0) {
    await db.insert(vehicles).values([
      { name: "Moving Van", capacityM3: "7.5", sortOrder: 0 },
      { name: "Small Truck", capacityM3: "19", sortOrder: 1 },
      { name: "Large Truck", capacityM3: "40", sortOrder: 2 },
    ]);
    console.log("  vehicles         3 vehicles");
  }

  // ── Site theme and branding ──
  // What the dashboard edits; the website reads these at render time.
  await db.insert(siteSettings).values(SETTING_DEFAULTS).onConflictDoNothing();
  console.log(`  site_settings    ${SETTING_DEFAULTS.length} settings`);

  // ── Editable website copy ──
  const blockRows = CONTENT_DEFAULTS.flatMap((block) =>
    (Object.keys(block.translations) as Array<keyof typeof block.translations>).map((locale) => ({
      section: block.section,
      slot: block.slot,
      locale,
      value: block.translations[locale],
      kind: block.kind,
      label: block.label,
      sortOrder: block.sortOrder,
    })),
  );

  await db.insert(contentBlocks).values(blockRows).onConflictDoNothing();
  console.log(`  content_blocks   ${blockRows.length} blocks (${CONTENT_DEFAULTS.length} slots × 4 locales)`);

  // ── Admin account ──
  if (env.SEED_ADMIN_EMAIL && env.SEED_ADMIN_PASSWORD) {
    const passwordHash = await argon2.hash(env.SEED_ADMIN_PASSWORD, {
      type: argon2.argon2id,
      memoryCost: 19_456,
      timeCost: 2,
      parallelism: 1,
    });

    const inserted = await db
      .insert(users)
      .values({
        email: env.SEED_ADMIN_EMAIL.toLowerCase(),
        passwordHash,
        fullName: env.SEED_ADMIN_NAME ?? "Admin",
        role: "admin",
        emailVerifiedAt: new Date(),
      })
      .onConflictDoNothing()
      .returning({ id: users.id });

    console.log(
      inserted.length > 0
        ? `  users            admin created (${env.SEED_ADMIN_EMAIL})`
        : "  users            admin already exists, left unchanged",
    );
  } else {
    console.log("  users            skipped (SEED_ADMIN_* not set)");
  }

  console.log("\nSeed complete.");
}

function f(
  category: string,
  name: string,
  price: string,
  disposalPrice: string,
  assemblyPrice: string,
  disassemblyPrice: string,
  volumeM3: string,
) {
  return {
    kind: "furniture" as const,
    category,
    name,
    price,
    disposalPrice,
    assemblyPrice,
    disassemblyPrice,
    volumeM3,
  };
}

/** A special item: priced per piece, named by a code the engine quotes with. */
function sp(code: string, name: string, price: string) {
  return {
    kind: "special" as const,
    category: "Besondere Gegenstände",
    code,
    name,
    price,
    disposalPrice: "0",
    assemblyPrice: "0",
    disassemblyPrice: "0",
    volumeM3: "0",
  };
}

function c(category: string, name: string, price: string, disposalPrice: string) {
  return {
    kind: "cleaning" as const,
    category,
    name,
    price,
    disposalPrice,
    assemblyPrice: "0",
    disassemblyPrice: "0",
    volumeM3: "0",
  };
}

main()
  .then(() => closeDatabase())
  .then(() => process.exit(0))
  .catch(async (error: unknown) => {
    console.error("\nSeed failed:", error);
    await closeDatabase().catch(() => undefined);
    process.exit(1);
  });
