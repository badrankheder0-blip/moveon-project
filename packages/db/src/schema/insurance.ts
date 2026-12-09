import { sql } from "drizzle-orm";
import { check, customType, index, integer, jsonb, pgTable, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";

import { users } from "./identity.js";

export type InsurancePartValue = string | readonly string[] | boolean;
export type InsuranceValue = InsurancePartValue | { readonly [part: string]: InsurancePartValue } | null;
export type InsuranceAnswers = { readonly [key: string]: InsuranceValue };
export type InsuranceApplicationState = "draft" | "submitted" | "accepted" | "declined";

const bytea = customType<{ data: Buffer; driverData: Buffer }>({ dataType: () => "bytea" });

export const insuranceApplications = pgTable(
  "insurance_applications",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    number: text("number").notNull(),
    status: text("status").$type<InsuranceApplicationState>().notNull().default("draft"),
    companyName: text("company_name").notNull().default(""),
    products: jsonb("products").$type<string[]>().notNull().default([]),
    answers: jsonb("answers").$type<InsuranceAnswers>().notNull().default({}),
    createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
    updatedBy: uuid("updated_by").references(() => users.id, { onDelete: "set null" }),
    submittedAt: timestamp("submitted_at", { withTimezone: true }),
    decidedAt: timestamp("decided_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("insurance_applications_number_idx").on(table.number),
    index("insurance_applications_status_idx").on(table.status, table.updatedAt),
    check("insurance_applications_status_valid", sql`${table.status} in ('draft', 'submitted', 'accepted', 'declined')`),
  ],
);

function listTable<const Name extends string>(name: Name) {
  return pgTable(
    name,
    {
      id: uuid("id").primaryKey().defaultRandom(),
      applicationId: uuid("application_id")
        .notNull()
        .references(() => insuranceApplications.id, { onDelete: "cascade" }),
      sortOrder: integer("sort_order").notNull().default(0),
      data: jsonb("data").$type<InsuranceAnswers>().notNull().default({}),
      createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
      updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    },
    (table) => [index(`${name}_application_idx`).on(table.applicationId, table.sortOrder)],
  );
}

export const insuranceApplicationBranches = listTable("insurance_application_branches");
export const insuranceApplicationWarehouses = listTable("insurance_application_warehouses");
export const insuranceApplicationVehicles = listTable("insurance_application_vehicles");
export const insuranceApplicationLocations = listTable("insurance_application_locations");
export const insuranceApplicationPriorInsurance = listTable("insurance_application_prior_insurance");
export const insuranceApplicationClaims = listTable("insurance_application_claims");

export const insuranceApplicationFiles = pgTable(
  "insurance_application_files",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    applicationId: uuid("application_id")
      .notNull()
      .references(() => insuranceApplications.id, { onDelete: "cascade" }),
    field: text("field").notNull(),
    rowId: uuid("row_id"),
    name: text("name").notNull(),
    contentType: text("content_type").notNull(),
    bytes: integer("bytes").notNull(),
    data: bytea("data").notNull(),
    uploadedBy: uuid("uploaded_by").references(() => users.id, { onDelete: "set null" }),
    uploaderName: text("uploader_name").notNull().default(""),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("insurance_application_files_application_idx").on(table.applicationId, table.field)],
);
