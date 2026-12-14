import { sql } from "drizzle-orm";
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
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

import { teams } from "./crew.js";
import { users } from "./identity.js";
import { orders } from "./orders.js";

/**
 * What the admin dashboard runs the business with, beyond the bookings
 * themselves: the website inbox, hand-priced quotes, invoices, damage cases,
 * date-change requests, announcements, the automatic customer messages, the
 * service zones, the service catalogue and the configuration drafts.
 *
 * Field names follow the admin prototype (m-on-admin) where it named them.
 */

const money = (name: string) => numeric(name, { precision: 10, scale: 2 });

/** Text in the four site languages. */
export type Localized = { de?: string; en?: string; ar?: string; tr?: string };

// ── Website inbox ─────────────────────────────────────────────────────────

/**
 * A message sent from one of the website's forms: contact, business,
 * partnership or job application. Every field the form had is kept in
 * `data`, so the inbox can show it as it was filled in.
 */
export const leads = pgTable(
  "leads",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    /** "contact" | "business" | "partner" | "job" */
    kind: text("kind").notNull(),
    /** "new" | "read" | "replied" | "closed" */
    status: text("status").notNull().default("new"),
    /** The sender's name as one line ("Vorname Nachname"), or the company. */
    name: text("name").notNull(),
    // The halves of `name` when the form asked for a person (null for a
    // company-only message, and for messages split before these existed).
    firstName: text("first_name"),
    lastName: text("last_name"),
    email: text("email"),
    phone: text("phone"),
    company: text("company"),
    message: text("message"),
    data: jsonb("data").$type<Record<string, string>>().notNull().default({}),
    /** The office's own note, never shown to the sender. */
    note: text("note"),
    locale: text("locale").notNull().default("de"),
    readAt: timestamp("read_at", { withTimezone: true }),
    repliedAt: timestamp("replied_at", { withTimezone: true }),
    closedAt: timestamp("closed_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("leads_status_created_idx").on(table.status, table.createdAt)],
);

// ── Quotes & site visits ──────────────────────────────────────────────────

export interface QuoteLine {
  description: string;
  qty: number;
  /** Net price per unit, in euros. */
  unitNet: number;
  /** The service the line prices, by key; null or absent for a line of its own. */
  service?: string | null;
}

/**
 * A hand-priced quote (Angebot), for work that needs a site visit: a
 * renovation, a business move, a special request. Net prices; VAT on top.
 * Not the `quotes` table, which is the pricing engine's automatic result.
 *
 * request → visit → sent → accepted (creates an order) · declined
 */
export const salesQuotes = pgTable(
  "sales_quotes",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    /** "AN-2026-0001", issued on creation. */
    number: text("number").notNull(),
    status: text("status").notNull().default("request"),
    /** "website" | "phone" | "team" */
    source: text("source").notNull().default("team"),
    /** The customer's language for the quote and booking emails ("de" | "en" | "ar" | "tr"); set by website requests. */
    locale: text("locale"),
    customerType: text("customer_type").$type<"private" | "business">().notNull().default("private"),
    customerName: text("customer_name").notNull(),
    // The halves of `customerName`, as the quote form edits them.
    customerFirstName: text("customer_first_name"),
    customerLastName: text("customer_last_name"),
    customerEmail: text("customer_email"),
    customerPhone: text("customer_phone"),
    company: text("company"),
    address: text("address"),
    /** A service key ("moving", "renovation", …) or a custom service's code. */
    service: text("service"),
    needs: text("needs"),
    booking: jsonb("booking").$type<Record<string, unknown>>(),
    visitDate: date("visit_date"),
    visitTime: text("visit_time"),
    visitBy: text("visit_by"),
    visitNote: text("visit_note"),
    lines: jsonb("lines").$type<QuoteLine[]>().notNull().default([]),
    vatRate: numeric("vat_rate", { precision: 5, scale: 2 }).notNull().default("19"),
    validUntil: date("valid_until"),
    sentAt: timestamp("sent_at", { withTimezone: true }),
    acceptedAt: timestamp("accepted_at", { withTimezone: true }),
    declinedAt: timestamp("declined_at", { withTimezone: true }),
    /** The customer cancelled the request themselves, in their account (status "declined"). */
    withdrawnAt: timestamp("withdrawn_at", { withTimezone: true }),
    withdrawReason: text("withdraw_reason"),
    /** The booking an accepted quote became. */
    orderId: uuid("order_id").references(() => orders.id, { onDelete: "set null" }),
    /** The signed-in customer who submitted the website request. */
    customerUserId: uuid("customer_user_id").references(() => users.id, { onDelete: "set null" }),
    /** The public ANF reference the website shows on submission. */
    requestReference: text("request_reference"),
    leadId: uuid("lead_id").references(() => leads.id, { onDelete: "set null" }),
    createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("sales_quotes_number_idx").on(table.number),
    index("sales_quotes_status_idx").on(table.status),
    index("sales_quotes_customer_user_created_idx").on(table.customerUserId, table.createdAt),
  ],
);

const bytea = customType<{ data: Buffer; driverData: Buffer }>({ dataType: () => "bytea" });

/** "photo": the customer's own photos from the planner; never sent back with the offer. */
export type SalesQuoteFileKind = "company" | "attachment" | "photo";

export const salesQuoteFiles = pgTable(
  "sales_quote_files",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    quoteId: uuid("quote_id")
      .notNull()
      .references(() => salesQuotes.id, { onDelete: "cascade" }),
    kind: text("kind").$type<SalesQuoteFileKind>().notNull(),
    name: text("name").notNull(),
    contentType: text("content_type").notNull(),
    bytes: integer("bytes").notNull(),
    data: bytea("data").notNull(),
    uploadedBy: uuid("uploaded_by").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("sales_quote_files_quote_idx").on(table.quoteId)],
);

// ── Invoices ──────────────────────────────────────────────────────────────

export interface InvoiceLine {
  label: string;
  /** Gross amount in euros, VAT included, as the order's lines are. */
  amount: number;
  detail?: string;
  qty?: number;
  unit?: string;
  unitNet?: number;
}

export interface InvoiceDetails {
  customerType?: "private" | "business";
  services?: string[];
  serviceFrom?: string;
  serviceTo?: string;
  fromAddress?: string;
  toAddress?: string;
  description?: string;
  notes?: string;
  /** Set on an invoice that was cancelled after it was sent: its cancellation invoice. */
  cancellation?: { id: string; number: string; issueDate: string };
  /** On a cancellation invoice shaped as an invoice: the number it reverses, and why. */
  cancels?: string;
  cancelReason?: string;
}

export interface InvoiceParty {
  name: string;
  email?: string;
  address?: string;
  company?: string;
  vatId?: string;
}

/**
 * A German invoice (Rechnung), issued from an order. A snapshot: once issued
 * its lines, totals and parties do not follow later edits to the order.
 *
 * draft → sent → paid; "overdue" is a sent invoice past `dueDate`.
 */
export const invoices = pgTable(
  "invoices",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    /** "RE-2026-0001": per year, gap-free, from `invoice_counters`. */
    number: text("number").notNull(),
    orderId: uuid("order_id")
      .notNull()
      .references(() => orders.id, { onDelete: "restrict" }),
    status: text("status").notNull().default("draft"),
    issueDate: date("issue_date").notNull(),
    dueDate: date("due_date").notNull(),
    lines: jsonb("lines").$type<InvoiceLine[]>().notNull(),
    netAmount: money("net_amount").notNull(),
    vatRate: numeric("vat_rate", { precision: 5, scale: 2 }).notNull(),
    vatAmount: money("vat_amount").notNull(),
    totalGross: money("total_gross").notNull(),
    customer: jsonb("customer").$type<InvoiceParty>().notNull(),
    seller: jsonb("seller").$type<Record<string, string>>().notNull(),
    sentAt: timestamp("sent_at", { withTimezone: true }),
    paidAt: timestamp("paid_at", { withTimezone: true }),
    remindersSent: integer("reminders_sent").notNull().default(0),
    lastReminderAt: timestamp("last_reminder_at", { withTimezone: true }),
    /**
     * The dunning letters sent for it, in order: 1 the payment reminder,
     * 2 the first and 3 the final Mahnung, each with the fee it charged.
     * Kept beside the invoice, never on it: a sent invoice does not change.
     */
    dunning: jsonb("dunning").$type<{ stage: number; at: string; fee: string; manual?: boolean }[]>().notNull().default([]),
    quoteId: uuid("quote_id").references(() => salesQuotes.id, { onDelete: "set null" }),
    details: jsonb("details").$type<InvoiceDetails>().notNull().default({}),
    createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("invoices_number_idx").on(table.number),
    index("invoices_order_idx").on(table.orderId),
    index("invoices_status_idx").on(table.status),
  ],
);

/**
 * A cancellation invoice (Stornorechnung).
 *
 * A sent invoice is never changed or deleted (GoBD): cancelling one issues
 * this second document with its own number (ST-YYYY-NNNN, gap-free per
 * year), the same lines and amounts negated, and a reference to the invoice
 * it reverses. Both stay in the books; together they come to zero.
 */
export const invoiceCancellations = pgTable(
  "invoice_cancellations",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    number: text("number").notNull(),
    invoiceId: uuid("invoice_id")
      .notNull()
      .references(() => invoices.id, { onDelete: "restrict" }),
    orderId: uuid("order_id")
      .notNull()
      .references(() => orders.id, { onDelete: "restrict" }),
    issueDate: date("issue_date").notNull(),
    reason: text("reason"),
    /** The cancelled invoice's lines, amounts negated. */
    lines: jsonb("lines").$type<InvoiceLine[]>().notNull(),
    netAmount: money("net_amount").notNull(),
    vatRate: numeric("vat_rate", { precision: 5, scale: 2 }).notNull(),
    vatAmount: money("vat_amount").notNull(),
    totalGross: money("total_gross").notNull(),
    customer: jsonb("customer").$type<InvoiceParty>().notNull(),
    seller: jsonb("seller").$type<Record<string, string>>().notNull(),
    sentAt: timestamp("sent_at", { withTimezone: true }),
    createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("invoice_cancellations_number_idx").on(table.number),
    uniqueIndex("invoice_cancellations_invoice_idx").on(table.invoiceId),
    index("invoice_cancellations_issue_idx").on(table.issueDate),
  ],
);

export const invoiceFiles = pgTable(
  "invoice_files",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    invoiceId: uuid("invoice_id")
      .notNull()
      .references(() => invoices.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    contentType: text("content_type").notNull(),
    bytes: integer("bytes").notNull(),
    data: bytea("data").notNull(),
    uploadedBy: uuid("uploaded_by").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("invoice_files_invoice_idx").on(table.invoiceId)],
);

export const orderNotes = pgTable(
  "order_notes",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    orderId: uuid("order_id")
      .notNull()
      .references(() => orders.id, { onDelete: "cascade" }),
    day: date("day"),
    body: text("body").notNull(),
    authorId: uuid("author_id").references(() => users.id, { onDelete: "set null" }),
    authorName: text("author_name").notNull().default(""),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("order_notes_order_idx").on(table.orderId)],
);

export const orderFiles = pgTable(
  "order_files",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    orderId: uuid("order_id")
      .notNull()
      .references(() => orders.id, { onDelete: "cascade" }),
    day: date("day"),
    name: text("name").notNull(),
    contentType: text("content_type").notNull(),
    bytes: integer("bytes").notNull(),
    data: bytea("data").notNull(),
    uploadedBy: uuid("uploaded_by").references(() => users.id, { onDelete: "set null" }),
    uploaderName: text("uploader_name").notNull().default(""),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("order_files_order_idx").on(table.orderId)],
);

/**
 * The job day as the team records it on the crew page: which checklist steps
 * are done (key → when and by whom), and the customer's signature on
 * handover (a PNG, the name they gave, when, and which team member took it).
 */
export const orderJobReports = pgTable("order_job_reports", {
  orderId: uuid("order_id")
    .primaryKey()
    .references(() => orders.id, { onDelete: "cascade" }),
  checklist: jsonb("checklist").$type<Record<string, { at: string; by: string }>>().notNull().default({}),
  signature: bytea("signature"),
  signedName: text("signed_name"),
  signedAt: timestamp("signed_at", { withTimezone: true }),
  signedBy: text("signed_by"),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

/** PDF snapshots of offers, kept separately from the office's editable files. */
export const orderQuoteDocuments = pgTable(
  "order_quote_documents",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    orderId: uuid("order_id").notNull().references(() => orders.id, { onDelete: "cascade" }),
    filename: text("filename").notNull(),
    data: bytea("data").notNull(),
    mail: jsonb("mail").$type<Pick<typeof orders.$inferSelect,
      "contactName" | "contactFirstName" | "contactEmail" | "locale" | "scheduledDate" | "scheduledTime" | "totalGross" | "depositAmount"
    >>().notNull(),
    sentAt: timestamp("sent_at", { withTimezone: true }),
    /** Set for automatic offers. A worker moves it forward when claiming a send. */
    sendAfter: timestamp("send_after", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("order_quote_documents_order_idx").on(table.orderId, table.createdAt),
    index("order_quote_documents_pending_idx").on(table.sendAfter).where(sql`${table.sentAt} is null and ${table.sendAfter} is not null`),
  ],
);

/** The last invoice and quote number issued per year, kept gap-free. */
export const documentCounters = pgTable(
  "document_counters",
  {
    /** "invoice" | "quote" */
    kind: text("kind").notNull(),
    year: integer("year").notNull(),
    last: integer("last").notNull().default(0),
  },
  (table) => [primaryKey({ columns: [table.kind, table.year] })],
);

// ── Damage cases ──────────────────────────────────────────────────────────

/**
 * A damage report, from first report to solution.
 * reported → checking → insurer → resolved · rejected
 */
export type DamageKind = "cargo" | "building" | "vehicle" | "person" | "other";
export type DamageInsuranceType = "carrier_liability" | "business_liability" | "transport" | "vehicle" | "other";
export type DamagePhase = "packing" | "loading" | "transport" | "unloading" | "assembly" | "storage" | "other";
export type DamageNoticeForm = "delivery_receipt" | "written" | "email" | "phone" | "in_person";
export type DamageLiabilityBasis = "hgb" | "extended" | "other";
export type DamageDocumentKey = "photos" | "damage_report" | "delivery_receipt" | "contract" | "inventory" | "purchase_receipts" | "estimate" | "repair_invoice" | "police_report" | "correspondence" | "other";

export interface DamageItem {
  id: string;
  name: string;
  makeModel?: string;
  purchaseYear?: string;
  purchasePrice?: number | null;
  damage?: string;
  repairable?: boolean | null;
  repairCost?: number | null;
  replacementValue?: number | null;
  currentValue?: number | null;
  claimed?: number | null;
}

export interface DamageCaseFile {
  kind?: DamageKind;
  insurer?: { name?: string; insuranceType?: DamageInsuranceType; policyNumber?: string; claimNumber?: string; broker?: string; contact?: string; email?: string; phone?: string; reportedOn?: string };
  contract?: { volumeM3?: number | null; liabilityBasis?: DamageLiabilityBasis; extendedSum?: number | null; moveDate?: string; deliveredOn?: string; loadingAddress?: string; unloadingAddress?: string };
  incident?: { date?: string; time?: string; place?: string; phase?: DamagePhase; howItHappened?: string; discoveredOn?: string; visible?: boolean | null; noticeOn?: string; noticeForm?: DamageNoticeForm; reservationOnReceipt?: boolean | null; reservationText?: string };
  police?: { involved?: boolean | null; station?: string; fileNumber?: string };
  witnesses?: { name: string; contact?: string }[];
  claimant?: { name?: string; address?: string; phone?: string; email?: string; iban?: string; accountHolder?: string; vatDeductible?: boolean | null };
  crew?: { names?: string; teamLead?: string; causedBy?: string; vehiclePlate?: string };
  items?: DamageItem[];
  documents?: Partial<Record<DamageDocumentKey, boolean>>;
  payout?: { deductible?: number | null; insurerPaid?: number | null; insurerPaidOn?: string; companyPaid?: number | null; customerPaidOn?: string; method?: string };
}

export const damageClaims = pgTable(
  "damage_claims",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    caseNumber: text("case_number"),
    orderId: uuid("order_id").references(() => orders.id, { onDelete: "set null" }),
    /** "customer" | "crew" | "team" */
    source: text("source").notNull().default("team"),
    status: text("status").notNull().default("reported"),
    item: text("item").notNull(),
    description: text("description"),
    photos: jsonb("photos").$type<string[]>().notNull().default([]),
    claimedAmount: money("claimed_amount"),
    approvedAmount: money("approved_amount"),
    /** "repair" | "compensation" | "replacement" | "none" */
    solution: text("solution"),
    notes: text("notes"),
    caseFile: jsonb("case_file").$type<DamageCaseFile>().notNull().default({}),
    reportedBy: uuid("reported_by").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("damage_claims_status_idx").on(table.status),
    index("damage_claims_order_idx").on(table.orderId),
    uniqueIndex("damage_claims_case_number_idx").on(table.caseNumber),
  ],
);

export const damageClaimFiles = pgTable(
  "damage_claim_files",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    claimId: uuid("claim_id")
      .notNull()
      .references(() => damageClaims.id, { onDelete: "cascade" }),
    category: text("category").notNull().default("other"),
    name: text("name").notNull(),
    contentType: text("content_type").notNull(),
    bytes: integer("bytes").notNull(),
    data: bytea("data").notNull(),
    uploadedBy: uuid("uploaded_by").references(() => users.id, { onDelete: "set null" }),
    uploaderName: text("uploader_name").notNull().default(""),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("damage_claim_files_claim_idx").on(table.claimId)],
);

// ── Date-change requests ──────────────────────────────────────────────────

/** A customer asking to move their booking. requested → approved · declined */
export const dateChangeRequests = pgTable(
  "date_change_requests",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    orderId: uuid("order_id")
      .notNull()
      .references(() => orders.id, { onDelete: "cascade" }),
    requestedDate: date("requested_date").notNull(),
    requestedTime: text("requested_time"),
    reason: text("reason"),
    status: text("status").notNull().default("requested"),
    decidedBy: uuid("decided_by").references(() => users.id, { onDelete: "set null" }),
    decidedAt: timestamp("decided_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("date_change_requests_order_idx").on(table.orderId)],
);

// ── Announcements ─────────────────────────────────────────────────────────

/**
 * A one-off notification to customers, employees or chosen people. Text per
 * language; an empty language falls back to German.
 */
export const notifications = pgTable(
  "notifications",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    /** "customers" | "employees" | "everyone" | "individual" */
    audience: text("audience").notNull(),
    /** User ids, for "individual". */
    recipients: jsonb("recipients").$type<string[]>().notNull().default([]),
    /** "info" | "important" | "offer" */
    kind: text("kind").notNull().default("info"),
    title: jsonb("title").$type<Localized>().notNull(),
    body: jsonb("body").$type<Localized>().notNull(),
    buttonText: jsonb("button_text").$type<Localized>(),
    buttonUrl: text("button_url"),
    /** "inapp" | "email" | "sms" | "whatsapp" */
    channels: jsonb("channels").$type<string[]>().notNull().default(["inapp"]),
    scheduledAt: timestamp("scheduled_at", { withTimezone: true }),
    sentAt: timestamp("sent_at", { withTimezone: true }),
    createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("notifications_sent_idx").on(table.sentAt)],
);

export const notificationReads = pgTable(
  "notification_reads",
  {
    notificationId: uuid("notification_id")
      .notNull()
      .references(() => notifications.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    readAt: timestamp("read_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [primaryKey({ columns: [table.notificationId, table.userId] })],
);

// ── Automatic customer messages ───────────────────────────────────────────

/**
 * The groups Customer messages are listed in: four built-in ones (booking,
 * day of service, invoices & payments, after the service) and any the office
 * creates. Built-in categories can be renamed, never deleted.
 */
export const messageCategories = pgTable("message_categories", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: jsonb("name").$type<Localized>().notNull(),
  sortOrder: integer("sort_order").notNull().default(0),
  isSystem: boolean("is_system").notNull().default(false),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

/**
 * The automatic customer messages: the six built-in ones (booking confirmed,
 * reminder, crew on the way, invoice sent, payment reminder, review request)
 * and any the office writes itself ("custom:<uuid>"), each sent on a trigger.
 *
 * `categoryId` has no foreign key on purpose: a category deleted later leaves
 * its messages uncategorised instead of failing a publish.
 */
export const messageTemplates = pgTable("message_templates", {
  key: text("key").primaryKey(),
  categoryId: uuid("category_id"),
  /** The title of a message the office wrote; built-in ones are named by the dashboard. */
  name: jsonb("name").$type<Localized>(),
  /** "booking_confirmed" | "day_before" | "crew_on_way" | "invoice_sent" | "invoice_overdue" | "after_service" */
  trigger: text("trigger").notNull().default("booking_confirmed"),
  isSystem: boolean("is_system").notNull().default(false),
  sortOrder: integer("sort_order").notNull().default(0),
  isEnabled: boolean("is_enabled").notNull().default(true),
  channels: jsonb("channels").$type<string[]>().notNull().default(["email"]),
  subject: jsonb("subject").$type<Localized>().notNull(),
  body: jsonb("body").$type<Localized>().notNull(),
  updatedBy: uuid("updated_by").references(() => users.id, { onDelete: "set null" }),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const messageLog = pgTable(
  "message_log",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    templateKey: text("template_key").notNull(),
    orderId: uuid("order_id").references(() => orders.id, { onDelete: "set null" }),
    channel: text("channel").notNull(),
    recipient: text("recipient").notNull(),
    /** "sent" | "failed" | "test" */
    status: text("status").notNull(),
    error: text("error"),
    sentAt: timestamp("sent_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("message_log_template_idx").on(table.templateKey, table.sentAt)],
);

// ── Service zones ─────────────────────────────────────────────────────────

/** An area m.on serves, drawn on a map, matched by postcode prefix. */
export type ZoneKind = "custom" | "cities" | "state" | "country";
/** One town of a zone made of several, by its OpenStreetMap boundary. */
export interface ZonePlace {
  ref: string;
  name: string;
  area?: string;
}
export type ZoneBoundary = [number, number][][][];

export const serviceZones = pgTable(
  "service_zones",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    name: text("name").notNull(),
    colour: text("colour").notNull().default("#d71635"),
    /** [lat, lng] corners. */
    polygon: jsonb("polygon").$type<[number, number][]>().notNull().default([]),
    postcodePrefixes: jsonb("postcode_prefixes").$type<string[]>().notNull().default([]),
    kind: text("kind").$type<ZoneKind>().notNull().default("custom"),
    regionCode: text("region_code"),
    boundary: jsonb("boundary").$type<ZoneBoundary>(),
    /** For a zone of several towns: which, whose boundaries make `boundary`. */
    places: jsonb("places").$type<ZonePlace[]>().notNull().default([]),
    /** Travel surcharge added as a price line, in euros. */
    surcharge: money("surcharge").notNull().default("0"),
    /**
     * The team responsible for this area. A new order whose pickup address
     * lies in the area is assigned to this team, and only this team sees it.
     */
    teamId: uuid("team_id").references(() => teams.id, { onDelete: "set null" }),
    isActive: boolean("is_active").notNull().default(true),
    sortOrder: integer("sort_order").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    check("service_zones_surcharge_non_negative", sql`${table.surcharge} >= 0`),
    check("service_zones_kind_valid", sql`${table.kind} in ('custom', 'cities', 'state', 'country')`),
  ],
);

// ── Super-admin approvals ─────────────────────────────────────────────────

/**
 * A sensitive money action held for the owner: issuing or changing an
 * invoice, confirming a payment by hand, exporting financial data.
 *
 * Nothing happens when the request is made. `payload` is exactly what the
 * employee asked for; approving runs it (as the employee, with the approval
 * recorded beside it), rejecting leaves everything as it was. An approved
 * export is a one-time permission the employee then uses (`consumedAt`).
 *
 * pending → approved · rejected · failed (approved, but the action could no
 * longer be carried out — the order was cancelled in the meantime, say).
 */
export const approvalRequests = pgTable(
  "approval_requests",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    /** "invoice.create" | "invoice.status" | "payment.record" | "export.datev" | "export.reports" */
    kind: text("kind").notNull(),
    status: text("status").notNull().default("pending"),
    requestedBy: uuid("requested_by").references(() => users.id, { onDelete: "set null" }),
    /** Captured at the time, so the request still says who asked after the account goes. */
    requesterEmail: text("requester_email").notNull(),
    requesterName: text("requester_name"),
    /** What was asked for, exactly as the API would have run it. */
    payload: jsonb("payload").$type<Record<string, unknown>>().notNull(),
    /** What the owner reads before deciding: amount, customer, order, invoice, month. */
    summary: jsonb("summary").$type<Record<string, unknown>>().notNull().default({}),
    decidedBy: uuid("decided_by").references(() => users.id, { onDelete: "set null" }),
    decidedAt: timestamp("decided_at", { withTimezone: true }),
    /** The owner's reason for a rejection (optional), or why carrying it out failed. */
    decisionNote: text("decision_note"),
    /** What approving produced, e.g. the new invoice's id and number. */
    result: jsonb("result").$type<Record<string, unknown>>(),
    /** When an approved export was downloaded; it can be used once. */
    consumedAt: timestamp("consumed_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("approval_requests_status_idx").on(table.status, table.createdAt),
    index("approval_requests_requester_idx").on(table.requestedBy, table.createdAt),
  ],
);

// ── Service catalogue ─────────────────────────────────────────────────────

export interface FlowQuestion {
  id: string;
  /** "text" | "number" | "select" | "yesno" | "counter" | "address" | "photos" | "area" */
  type: string;
  label: Localized;
  required: boolean;
  options?: Localized[];
}

export interface FlowStep {
  id: string;
  title?: Localized;
  hint?: Localized;
  /** Built-in answers the office marks as required. */
  required?: string[];
  questions?: FlowQuestion[];
  /**
   * A custom service's step only: the planner's own blocks it shows before
   * its questions — "address" (where the service happens) and "access"
   * (floor, lift, parking, notes). Each appears at most once per service.
   */
  blocks?: ("address" | "access")[];
}

/**
 * The services the website offers: the four built-in ones and any custom
 * service, with what the booking flow asks for each.
 */
export const services = pgTable("services", {
  /** "moving" | "renovation" | "cleaning" | "disposal", or a custom code. */
  key: text("key").primaryKey(),
  isBuiltin: boolean("is_builtin").notNull().default(false),
  isActive: boolean("is_active").notNull().default(true),
  name: jsonb("name").$type<Localized>().notNull(),
  description: jsonb("description").$type<Localized>().notNull().default({}),
  tagline: jsonb("tagline").$type<Localized>().notNull().default({}),
  image: text("image"),
  icon: text("icon"),
  /** Custom services: "quote" (request a quote) for now. */
  pricingModel: text("pricing_model").notNull().default("quote"),
  flow: jsonb("flow").$type<FlowStep[]>().notNull().default([]),
  sortOrder: integer("sort_order").notNull().default(0),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

// ── Configuration drafts ──────────────────────────────────────────────────

/**
 * Configuration edits waiting for "Save & publish".
 *
 * The dashboard edits prices, services, zones, discounts, settings, content
 * and the rest as a draft; only publishing changes what the website and the
 * booking flow show. One row per edited thing: `domain` names the table it
 * belongs to ("pricing", "content", …) and `ref` the row ("per_km",
 * "home|hero.1.title|de", …). Publishing applies every row in one
 * transaction and clears them.
 */
/**
 * jsonb that keeps the type the value was written with.
 *
 * postgres.js already decodes jsonb, and drizzle's own `jsonb` then runs
 * JSON.parse over the decoded result. For an object that is harmless, but a
 * stored JSON *string* goes through twice: "7.77" comes back as the number
 * 7.77 while "abc" stays a string. Draft values are the one place a bare
 * string is stored, and a publisher that checks `typeof value === "string"`
 * silently dropped every numeric edit because of it — a published price that
 * never changed. Decoding once keeps a draft exactly what the dashboard sent.
 */
const draftValue = customType<{ data: unknown; driverData: unknown }>({
  dataType: () => "jsonb",
  // The write path is unchanged: drizzle's jsonb serialises the same way.
  toDriver: (value) => JSON.stringify(value),
  // postgres.js has already parsed this — parsing again is the bug.
  fromDriver: (value) => value,
});

export const configDrafts = pgTable(
  "config_drafts",
  {
    domain: text("domain").notNull(),
    ref: text("ref").notNull(),
    value: draftValue("value").notNull(),
    updatedBy: uuid("updated_by").references(() => users.id, { onDelete: "set null" }),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [primaryKey({ columns: [table.domain, table.ref] })],
);

/** When configuration was last published, and by whom. */
export const configPublishes = pgTable("config_publishes", {
  id: uuid("id").primaryKey().defaultRandom(),
  changes: integer("changes").notNull(),
  publishedBy: uuid("published_by").references(() => users.id, { onDelete: "set null" }),
  publishedAt: timestamp("published_at", { withTimezone: true }).notNull().defaultNow(),
});
