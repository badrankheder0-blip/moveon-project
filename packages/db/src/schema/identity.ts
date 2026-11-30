import { relations } from "drizzle-orm";
import {
  boolean,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

import { customerTypeEnum, userRoleEnum, userStatusEnum } from "./enums.js";

/**
 * An address a customer keeps in their account ("Home", "New flat"), as the
 * website prototype's address book stores them. Validated by the API.
 */
/** The customer's own address on their profile: four fields, all optional. */
export interface ProfileAddress {
  street: string;
  houseNumber: string;
  zip: string;
  city: string;
}

export interface SavedAddress {
  id: string;
  label: string;
  street: string;
  zip: string;
  city: string;
  /** "0" is the ground floor; "10+" the prototype's top choice. */
  floor: string;
  lift: "yes" | "no";
  isDefault: boolean;
}

/**
 * Users own their credentials here rather than in an external provider.
 *
 * `role` is deliberately NOT writable by the client. In the legacy app the
 * browser could issue `update({ role })` directly against the database; role
 * changes now only happen through an admin-only endpoint.
 */
export const users = pgTable(
  "users",
  {
    id: uuid("id").primaryKey().defaultRandom(),

    email: text("email").notNull(),
    // Argon2id hash. Never a plaintext or reversible value.
    passwordHash: text("password_hash").notNull(),

    fullName: text("full_name").notNull(),
    // The two halves of `fullName`, kept apart as the profile edits them.
    // Null on accounts made before they existed; the profile then splits
    // `fullName` once. `fullName` stays the name everything else shows.
    firstName: text("first_name"),
    lastName: text("last_name"),
    phone: text("phone"),
    // The profile photo, as a small JPEG data URL the browser has already
    // squared and shrunk (the API checks the bytes and the size).
    avatar: text("avatar"),
    profileAddress: jsonb("profile_address").$type<ProfileAddress>(),
    // Private person or company, as the profile sets it. A company keeps its
    // name and tax number (Steuernummer or USt-IdNr.) here; a private account
    // has both null.
    customerType: customerTypeEnum("customer_type").notNull().default("private"),
    companyName: text("company_name"),
    taxNumber: text("tax_number"),

    role: userRoleEnum("role").notNull().default("customer"),
    status: userStatusEnum("status").notNull().default("active"),
    // The dashboard pages a "selected pages" member may open (lib/admin/nav
    // keys). Null means the role decides on its own: owners and full admins
    // open everything.
    pagePermissions: jsonb("page_permissions").$type<string[]>(),
    // The approval pages (APPROVAL_PAGES in @mon/core: "invoices", "reports")
    // on which this account's sensitive money actions wait for the owner's
    // approval. Only the owner changes it; every account starts with both,
    // and it means nothing on the owner's own account.
    approvalPages: jsonb("approval_pages").$type<string[]>().notNull().default(["invoices", "reports"]),

    emailVerifiedAt: timestamp("email_verified_at", { withTimezone: true }),
    lastLoginAt: timestamp("last_login_at", { withTimezone: true }),

    // Preferred UI language, used for emails, PDFs and assistant replies.
    locale: text("locale").notNull().default("de"),

    // The customer's address book in their account. Null until they save one.
    savedAddresses: jsonb("saved_addresses").$type<SavedAddress[]>(),

    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    // Case-insensitive uniqueness: "Ali@x.de" and "ali@x.de" are one account.
    uniqueIndex("users_email_lower_idx").on(table.email),
    index("users_role_idx").on(table.role),
  ],
);

/**
 * Refresh tokens are stored hashed and one row per session, so a single device
 * can be revoked without logging the user out everywhere.
 *
 * Rotation: on each refresh the old row is marked `revokedAt` and a new row is
 * written with `rotatedFromId` pointing back. Presenting an already-rotated
 * token means the token leaked — the service then revokes the whole chain.
 */
export const refreshTokens = pgTable(
  "refresh_tokens",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),

    tokenHash: text("token_hash").notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    rotatedFromId: uuid("rotated_from_id"),

    userAgent: text("user_agent"),
    ipAddress: text("ip_address"),

    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("refresh_tokens_hash_idx").on(table.tokenHash),
    index("refresh_tokens_user_idx").on(table.userId),
    index("refresh_tokens_expires_idx").on(table.expiresAt),
  ],
);

/**
 * Single-use tokens for password reset, email confirmation and login codes.
 * Stored hashed for the same reason as refresh tokens: a database leak must
 * not hand an attacker a working reset link.
 */
export const verificationTokens = pgTable(
  "verification_tokens",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),

    tokenHash: text("token_hash").notNull(),
    purpose: text("purpose").notNull(), // see VerificationPurpose in ./enums.ts
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    consumedAt: timestamp("consumed_at", { withTimezone: true }),

    /**
     * Failed verification attempts against this token.
     *
     * Only login codes need it, and they need it badly: a six-digit code is one
     * in a million, which unlimited guessing turns into a certainty. The
     * per-IP rate limit does not cover this on its own — it throttles a single
     * caller, while the value being protected is a specific user's code, and an
     * attacker spreading guesses across addresses stays under every per-IP
     * budget. Counting on the row caps the guesses the code itself will ever
     * accept, wherever they come from.
     *
     * Nullable would have meant every read handling "no count yet"; the default
     * keeps the counter a plain number from the moment the row exists.
     */
    attempts: integer("attempts").notNull().default(0),

    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("verification_tokens_hash_idx").on(table.tokenHash),
    index("verification_tokens_user_purpose_idx").on(table.userId, table.purpose),
  ],
);

/**
 * Append-only audit trail. Written ONLY by the server, inside the same
 * transaction as the change it records, with the actor taken from the verified
 * access token rather than from the request body.
 */
export const auditLogs = pgTable(
  "audit_logs",
  {
    id: uuid("id").primaryKey().defaultRandom(),

    // Nullable: system actions (cron, webhooks) have no user.
    actorId: uuid("actor_id").references(() => users.id, { onDelete: "set null" }),
    actorEmail: text("actor_email"),
    actorName: text("actor_name"),
    actorIsSystem: boolean("actor_is_system").notNull().default(false),

    action: text("action").notNull(), // e.g. "order.status_changed"
    entityType: text("entity_type").notNull(), // e.g. "order"
    entityId: text("entity_id"),
    // What a person calls the thing ("UP-2026-000001", "RE-2026-0004", an
    // email), captured at the time so the entry still reads after a rename.
    entityLabel: text("entity_label"),

    // Before/after snapshots of the changed fields only.
    changes: text("changes"),
    ipAddress: text("ip_address"),
    requestId: text("request_id"),

    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("audit_logs_entity_idx").on(table.entityType, table.entityId),
    index("audit_logs_actor_idx").on(table.actorId),
    index("audit_logs_created_idx").on(table.createdAt),
  ],
);

export const usersRelations = relations(users, ({ many }) => ({
  refreshTokens: many(refreshTokens),
  verificationTokens: many(verificationTokens),
}));

export const refreshTokensRelations = relations(refreshTokens, ({ one }) => ({
  user: one(users, { fields: [refreshTokens.userId], references: [users.id] }),
}));

export const verificationTokensRelations = relations(verificationTokens, ({ one }) => ({
  user: one(users, { fields: [verificationTokens.userId], references: [users.id] }),
}));
