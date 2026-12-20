import { relations, sql } from "drizzle-orm";
import {
  boolean,
  check,
  customType,
  date,
  index,
  integer,
  jsonb,
  numeric,
  pgTable,
  text,
  time,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

import { employees, teams, vehicles } from "./crew.js";
import { users } from "./identity.js";
import {
  calculationMethodEnum,
  customerTypeEnum,
  orderStatusEnum,
  serviceTypeEnum,
} from "./enums.js";
import type { PriceBreakdown, QuoteInput } from "@mon/core";

const money = (name: string) => numeric(name, { precision: 10, scale: 2 });

/**
 * A server-computed price quote.
 *
 * This table is the fix for the single worst flaw in the legacy app, where the
 * browser calculated the total and the insert trusted whatever it sent. Now:
 *
 *   1. The client POSTs the job description (`input`) — never a price.
 *   2. The server prices it and persists the result here.
 *   3. Order creation references `quoteId`; the server re-reads `totalGross`
 *      from this row.
 *
 * Quotes expire so a customer cannot hold a stale rate card indefinitely.
 */
export const quotes = pgTable(
  "quotes",
  {
    id: uuid("id").primaryKey().defaultRandom(),

    // Nullable: the calculator works without an account. On signup the quote
    // is attached to the new user instead of being retyped.
    userId: uuid("user_id").references(() => users.id, { onDelete: "set null" }),

    serviceType: serviceTypeEnum("service_type").notNull(),
    customerType: customerTypeEnum("customer_type").notNull().default("private"),

    // Exactly what the customer asked for, kept for reproducibility.
    input: jsonb("input").$type<QuoteInput>().notNull(),
    // Full line-by-line breakdown the server produced.
    breakdown: jsonb("breakdown").$type<PriceBreakdown>().notNull(),

    netAmount: money("net_amount").notNull(),
    vatRate: numeric("vat_rate", { precision: 5, scale: 2 }).notNull(),
    vatAmount: money("vat_amount").notNull(),
    totalGross: money("total_gross").notNull(),
    depositAmount: money("deposit_amount").notNull(),

    estimatedHours: numeric("estimated_hours", { precision: 5, scale: 2 }),
    distanceKm: numeric("distance_km", { precision: 8, scale: 2 }),

    // Which rate card produced this. If prices change, open quotes are stale.
    pricingVersion: integer("pricing_version").notNull().default(1),

    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    consumedAt: timestamp("consumed_at", { withTimezone: true }),

    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("quotes_user_idx").on(table.userId),
    index("quotes_expires_idx").on(table.expiresAt),
    check("quotes_total_non_negative", sql`${table.totalGross} >= 0`),
  ],
);

const bytea = customType<{ data: Buffer; driverData: Buffer }>({ dataType: () => "bytea" });

/**
 * Several services booked together in one go (e.g. moving, cleaning and
 * clearance). Each stays its own order, with its own confirmation, price and
 * invoice; the bundle gives them one reference, one overview email with a
 * PDF, and one deposit the customer transfers once for all of them.
 */
export const orderBundles = pgTable(
  "order_bundles",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    // "SB-2026-000012": the customer's transfer reference for the deposit.
    reference: text("reference").notNull(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    // The overview PDF as it was emailed.
    filename: text("filename"),
    data: bytea("data"),
    sentAt: timestamp("sent_at", { withTimezone: true }),
    // A worker moves it forward when it claims the send.
    sendAfter: timestamp("send_after", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("order_bundles_reference_idx").on(table.reference),
    index("order_bundles_user_idx").on(table.userId),
    index("order_bundles_unsent_idx").on(table.createdAt).where(sql`${table.sentAt} is null`),
  ],
);

/**
 * A booked job.
 *
 * Prices are copied from the quote at creation time and are never recomputed
 * from client input afterwards.
 */
/** The invoice recipient of an order (`orders.billing`). */
export interface OrderBilling {
  payer: "self" | "other";
  name: string;
  email?: string;
  phone?: string;
  /** One line: "Hohe Straße 10, 50667 Köln". */
  address: string;
}

export const orders = pgTable(
  "orders",
  {
    id: uuid("id").primaryKey().defaultRandom(),

    // Human-facing reference (e.g. "UP-2026-000142"), generated server-side.
    reference: text("reference").notNull(),

    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    quoteId: uuid("quote_id").references(() => quotes.id, { onDelete: "set null" }),

    status: orderStatusEnum("status").notNull().default("quoted"),
    serviceType: serviceTypeEnum("service_type").notNull(),
    customerType: customerTypeEnum("customer_type").notNull().default("private"),

    // ── Contact details captured at booking time ──
    contactName: text("contact_name").notNull(),
    // The halves of `contactName` ("Vorname Nachname"), which every screen
    // and mail still reads as the whole name.
    contactFirstName: text("contact_first_name"),
    contactLastName: text("contact_last_name"),
    contactEmail: text("contact_email").notNull(),
    contactPhone: text("contact_phone").notNull(),

    // ── Addresses ──
    // Moving uses origin + destination; disposal/cleaning use origin only.
    originAddress: text("origin_address").notNull(),
    destinationAddress: text("destination_address"),
    originFloor: integer("origin_floor").notNull().default(0),
    destinationFloor: integer("destination_floor").notNull().default(0),
    originHasElevator: boolean("origin_has_elevator").notNull().default(false),
    destinationHasElevator: boolean("destination_has_elevator").notNull().default(false),
    distanceKm: numeric("distance_km", { precision: 8, scale: 2 }),

    // ── Scope ──
    calculationMethod: calculationMethodEnum("calculation_method").notNull(),
    areaSqm: integer("area_sqm"),
    selectedItems: jsonb("selected_items").$type<Record<string, number>>(),
    extraServices: jsonb("extra_services").$type<Record<string, unknown>>(),

    // ── Scheduling ──
    // `date` not `timestamp`: a booking day is a calendar day, not an instant.
    scheduledDate: date("scheduled_date"),
    scheduledTime: time("scheduled_time"),
    // Long jobs spill into a second consecutive day.
    scheduledSecondDate: date("scheduled_second_date"),
    // How many of the day's capacity slots this job consumes.
    capacityUnits: integer("capacity_units").notNull().default(1),
    crewSize: integer("crew_size").notNull().default(2),
    estimatedHours: numeric("estimated_hours", { precision: 5, scale: 2 }),

    // ── Money (copied from the quote, authoritative) ──
    netAmount: money("net_amount").notNull(),
    vatRate: numeric("vat_rate", { precision: 5, scale: 2 }).notNull(),
    vatAmount: money("vat_amount").notNull(),
    totalGross: money("total_gross").notNull(),
    depositAmount: money("deposit_amount").notNull(),
    paidAmount: money("paid_amount").notNull().default("0"),
    discountCode: text("discount_code"),
    priceBreakdown: jsonb("price_breakdown").$type<PriceBreakdown>().notNull(),

    notes: text("notes"),
    locale: text("locale").notNull().default("de"),

    // ── Dispatch and the office (admin dashboard) ──
    // Assigning a team and a vehicle puts the job on the calendar, the crew
    // page and the team workload.
    teamId: uuid("team_id").references(() => teams.id, { onDelete: "set null" }),
    vehicleId: uuid("vehicle_id").references(() => vehicles.id, { onDelete: "set null" }),
    // The office's own notes, never shown to the customer.
    internalNotes: text("internal_notes"),
    // Every answer the customer gave in the booking flow, by question, plus
    // the ones the office filled in after calling them (`byTeam`).
    answers: jsonb("answers").$type<Record<string, { value: string; byTeam?: boolean }>>(),
    // Who the invoice is addressed to, as given when booking (0058): the
    // customer at their billing address, or another person who pays.
    billing: jsonb("billing").$type<OrderBilling>(),
    // Booked together with other services: one overview and one deposit.
    bundleId: uuid("bundle_id").references(() => orderBundles.id, { onDelete: "set null" }),

    // ── Lifecycle timestamps ──
    confirmedAt: timestamp("confirmed_at", { withTimezone: true }),
    cancelledAt: timestamp("cancelled_at", { withTimezone: true }),
    cancellationReason: text("cancellation_reason"),
    cancellationFee: money("cancellation_fee"),
    completedAt: timestamp("completed_at", { withTimezone: true }),
    reminderSentAt: timestamp("reminder_sent_at", { withTimezone: true }),

    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("orders_reference_idx").on(table.reference),
    // Supports the admin queue: filter by status, newest first.
    index("orders_status_created_idx").on(table.status, table.createdAt),
    // Supports capacity counting for a given day.
    index("orders_scheduled_date_idx").on(table.scheduledDate),
    index("orders_user_idx").on(table.userId),
    index("orders_bundle_idx").on(table.bundleId),
    check("orders_paid_not_negative", sql`${table.paidAmount} >= 0`),
    check("orders_capacity_positive", sql`${table.capacityUnits} > 0`),
  ],
);

export const orderTeamOffers = pgTable(
  "order_team_offers",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    orderId: uuid("order_id").notNull().references(() => orders.id, { onDelete: "cascade" }),
    teamId: uuid("team_id").references(() => teams.id, { onDelete: "set null" }),
    teamName: text("team_name").notNull(),
    areaName: text("area_name"),
    status: text("status").$type<"pending" | "accepted" | "rejected" | "withdrawn">().notNull().default("pending"),
    isCurrent: boolean("is_current").notNull().default(true),
    decidedBy: uuid("decided_by").references(() => employees.id, { onDelete: "set null" }),
    decidedByName: text("decided_by_name"),
    decidedAt: timestamp("decided_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("order_team_offers_order_idx").on(table.orderId, table.createdAt),
    uniqueIndex("order_team_offers_current_idx").on(table.orderId).where(sql`${table.isCurrent}`),
    check("order_team_offers_status_check", sql`${table.status} in ('pending', 'accepted', 'rejected', 'withdrawn')`),
  ],
);

/**
 * Add-on services attached to a primary order (e.g. disposal booked alongside
 * a move). Modelled as rows rather than a JSON blob so they can be priced,
 * reported on, and cancelled individually.
 */
export const orderAddons = pgTable(
  "order_addons",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    orderId: uuid("order_id")
      .notNull()
      .references(() => orders.id, { onDelete: "cascade" }),

    serviceType: serviceTypeEnum("service_type").notNull(),
    address: text("address").notNull(),
    calculationMethod: calculationMethodEnum("calculation_method").notNull(),
    areaSqm: integer("area_sqm"),
    selectedItems: jsonb("selected_items").$type<Record<string, number>>(),

    netAmount: money("net_amount").notNull(),
    vatAmount: money("vat_amount").notNull(),
    totalGross: money("total_gross").notNull(),
    priceBreakdown: jsonb("price_breakdown").$type<PriceBreakdown>().notNull(),

    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("order_addons_order_idx").on(table.orderId)],
);

/**
 * Payments recorded against an order. An append-only ledger rather than a
 * single mutable `paid_amount`, so partial payments and refunds have history.
 */
export const payments = pgTable(
  "payments",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    orderId: uuid("order_id")
      .notNull()
      .references(() => orders.id, { onDelete: "cascade" }),

    amount: money("amount").notNull(),
    kind: text("kind").notNull(), // "deposit" | "balance" | "refund"
    method: text("method"), // "bank_transfer" | "cash" | "card"
    reference: text("reference"),
    note: text("note"),

    recordedBy: uuid("recorded_by").references(() => users.id, { onDelete: "set null" }),
    recordedAt: timestamp("recorded_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("payments_order_idx").on(table.orderId)],
);

export const ordersRelations = relations(orders, ({ one, many }) => ({
  user: one(users, { fields: [orders.userId], references: [users.id] }),
  quote: one(quotes, { fields: [orders.quoteId], references: [quotes.id] }),
  addons: many(orderAddons),
  payments: many(payments),
}));

export const orderAddonsRelations = relations(orderAddons, ({ one }) => ({
  order: one(orders, { fields: [orderAddons.orderId], references: [orders.id] }),
}));

export const paymentsRelations = relations(payments, ({ one }) => ({
  order: one(orders, { fields: [payments.orderId], references: [orders.id] }),
}));

export const quotesRelations = relations(quotes, ({ one }) => ({
  user: one(users, { fields: [quotes.userId], references: [users.id] }),
}));
