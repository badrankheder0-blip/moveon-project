import {
  APPLICATION_STATUSES,
  applicationStatusLabel,
  AUDIT_KINDS,
  CLAIM_STATUS_LABELS,
  INVOICE_STATUS_LABELS,
  LEAD_STATUS_LABELS,
  ORDER_STATUS_LABELS,
  PAYMENT_STAGE_LABELS,
  paymentStageOf,
  QUOTE_STATUS_LABELS,
  SERVICE_LABELS,
  type Permission,
} from "@mon/core";
import { db, schema } from "@mon/db";
import { orderCompany } from "../orders/company.js";
import { and, asc, desc, eq, gte, ilike, isNotNull, isNull, lt, ne, or, sql, type SQL } from "drizzle-orm";
import { z } from "zod";

import { BY_STAFF, kindCondition } from "../audit/audit.routes.js";
import { listCustomers } from "../customers/customers.routes.js";
import { stateOf } from "../invoices/invoices.service.js";
import { exportOrders } from "../orders/orders.service.js";
import { calendarDay } from "../../lib/schemas.js";

/**
 * Every table the dashboard can export, in one place.
 *
 * A dataset says who may export it (the capability its page needs), which
 * filters it takes (the same ones the page shows), its columns with their
 * names in the four dashboard languages, and how to read its rows. The export
 * route (exports.routes.ts) adds what every export has in common: the owner's
 * approval for anyone else, and the audit entry.
 *
 * Values are returned raw — numbers as numbers, days as "YYYY-MM-DD",
 * instants as ISO — with a column type, so the browser formats them for the
 * viewer's language and for Excel. Codes (statuses, services) are turned into
 * words here, in the requested language.
 */

export type Lang = "de" | "en" | "ar" | "tr";
type Words = Record<Lang, string>;

export type ColumnType = "text" | "money" | "number" | "date" | "datetime";

export interface Column {
  key: string;
  label: Words;
  type?: ColumnType;
}

export type Row = Record<string, string | number | null>;

export interface Dataset {
  /** The dashboard page it is exported from (for the audit trail and the approval). */
  page: string;
  permission: Permission;
  filters: z.ZodType<Record<string, unknown>>;
  columns: Column[];
  rows(filters: Record<string, unknown>, lang: Lang): Promise<Row[]>;
}

/** The most rows one export carries. */
export const EXPORT_MAX_ROWS = 10_000;

const w = (de: string, en: string, ar: string, tr: string): Words => ({ de, en, ar, tr });

const day = calendarDay;
const search = z.string().trim().max(120).optional();

/** A LIKE pattern with the wildcards in the term escaped. */
const like = (term: string) => `%${term.replace(/[\\%_]/g, "\\$&")}%`;

const iso = (value: Date | string | null | undefined) => (value ? new Date(value).toISOString() : null);
const num = (value: string | number | null | undefined) => (value === null || value === undefined || value === "" ? null : Number(value));

// ── Words for codes ───────────────────────────────────────────────────────

// Statuses and services use the shared words (@mon/core labels): the same
// the dashboard pages, the customer's account and the emails use.





const LEAD_KIND: Record<string, Words> = {
  contact: w("Kontakt", "Contact", "تواصل", "İletişim"),
  business: w("Geschäftskunde", "Business", "شركة", "Kurumsal"),
  partner: w("Partner", "Partner", "شريك", "Ortak"),
  job: w("Bewerbung", "Job application", "طلب توظيف", "İş başvurusu"),
};



const EMPLOYEE_ROLE: Record<string, Words> = {
  team_lead: w("Teamleiter", "Team lead", "قائد الفريق", "Ekip lideri"),
  driver: w("Fahrer", "Driver", "سائق", "Şoför"),
  mover: w("Träger", "Mover", "عامل نقل", "Taşıyıcı"),
  cleaner: w("Reinigungskraft", "Cleaner", "عامل تنظيف", "Temizlikçi"),
};

const EMPLOYEE_STATUS: Record<string, Words> = {
  available: w("Verfügbar", "Available", "متاح", "Müsait"),
  holiday: w("Urlaub", "Holiday", "إجازة", "İzinli"),
  sick: w("Krank", "Sick", "مريض", "Hasta"),
};

const ACCOUNT_ROLE: Record<string, Words> = {
  super_admin: w("Inhaber", "Owner", "المالك", "Sahip"),
  admin: w("Vollzugriff", "Full access", "صلاحية كاملة", "Tam erişim"),
  operator: w("Ausgewählte Seiten", "Selected pages", "صفحات محددة", "Seçili sayfalar"),
  customer_service: w("Ausgewählte Seiten", "Selected pages", "صفحات محددة", "Seçili sayfalar"),
  customer: w("Kunde", "Customer", "زبون", "Müşteri"),
};

const CUSTOMER_TYPE: Record<string, Words> = {
  private: w("Privat", "Private", "فرد", "Bireysel"),
  business: w("Firma", "Business", "شركة", "Kurumsal"),
};

const YES_NO = { yes: w("Ja", "Yes", "نعم", "Evet"), no: w("Nein", "No", "لا", "Hayır") };

/**
 * Every service's name as the office keeps it (services table, renames and
 * services of its own included), over the built-in names.
 */
async function serviceWords(): Promise<Record<string, Words>> {
  const rows = await db.select({ key: schema.services.key, name: schema.services.name }).from(schema.services);
  const named = rows.map(({ key, name }) => {
    const own = (name ?? {}) as Partial<Words>;
    const base: Words = (SERVICE_LABELS as Record<string, Words>)[key] ?? { de: key, en: key, ar: key, tr: key };
    return [key, { de: own.de || base.de, en: own.en || own.de || base.en, ar: own.ar || own.de || base.ar, tr: own.tr || own.de || base.tr }] as const;
  });
  return { ...SERVICE_LABELS, ...Object.fromEntries(named) };
}

const word = (map: Record<string, Words>, code: string | null | undefined, lang: Lang) => (code ? (map[code]?.[lang] ?? code) : null);
/** What an order bills, as the invoices do: its price, or once cancelled only its fee. */
const billed = (order: { status: string; totalGross: string | null; cancellationFee?: string | null }) =>
  num(order.status === "cancelled" ? (order.cancellationFee ?? "0") : order.totalGross);
/** An order's status as its dashboard pill reads: for a confirmed one, how far its payment has come. */
const orderStatusWord = (order: Parameters<typeof paymentStageOf>[0], lang: Lang) => {
  const stage = paymentStageOf(order);
  return stage ? PAYMENT_STAGE_LABELS[stage][lang] : word(ORDER_STATUS_LABELS, order.status, lang);
};
const yesNo = (value: boolean, lang: Lang) => YES_NO[value ? "yes" : "no"][lang];

// ── Common columns ────────────────────────────────────────────────────────

const C = {
  created: { key: "createdAt", label: w("Erstellt", "Created", "تاريخ الإنشاء", "Oluşturuldu"), type: "datetime" as const },
  name: { key: "name", label: w("Name", "Name", "الاسم", "Ad"), type: "text" as const },
  email: { key: "email", label: w("E-Mail", "Email", "البريد الإلكتروني", "E-posta"), type: "text" as const },
  phone: { key: "phone", label: w("Telefon", "Phone", "الهاتف", "Telefon"), type: "text" as const },
  company: { key: "company", label: w("Firma", "Company", "الشركة", "Firma"), type: "text" as const },
  status: { key: "status", label: w("Status", "Status", "الحالة", "Durum"), type: "text" as const },
  order: { key: "order", label: w("Auftrag", "Order", "الطلب", "Sipariş"), type: "text" as const },
  customer: { key: "customer", label: w("Kunde", "Customer", "الزبون", "Müşteri"), type: "text" as const },
  active: { key: "active", label: w("Aktiv", "Active", "مفعّل", "Aktif"), type: "text" as const },
};

// ── The datasets ──────────────────────────────────────────────────────────

const orderFilters = z.object({
  status: z.enum(["quoted", "confirmed", "cancelled", "completed"]).optional(),
  search,
  dateField: z.enum(["created", "scheduled"]).default("created"),
  from: day.optional(),
  to: day.optional(),
  sort: z.enum(["newest", "oldest"]).default("newest"),
});

const orders: Dataset = {
  page: "orders",
  permission: "orders.read",
  filters: orderFilters,
  columns: [
    { key: "reference", label: w("Auftrag", "Order", "الطلب", "Sipariş") },
    C.created,
    C.status,
    C.customer,
    C.company,
    C.email,
    C.phone,
    { key: "service", label: w("Leistung", "Service", "الخدمة", "Hizmet") },
    { key: "jobDate", label: w("Einsatztermin", "Job date", "موعد التنفيذ", "İş tarihi"), type: "date" },
    { key: "team", label: w("Team", "Team", "الفريق", "Ekip") },
    { key: "vehicle", label: w("Fahrzeug", "Vehicle", "السيارة", "Araç") },
    { key: "discount", label: w("Rabatt", "Discount", "الخصم", "İndirim"), type: "money" },
    // What the order bills: its price, or once cancelled only the fee (0 when free), so the column adds up.
    { key: "total", label: w("Summe", "Total", "المجموع", "Toplam"), type: "money" },
    { key: "paid", label: w("Bezahlt", "Paid", "المدفوع", "Ödenen"), type: "money" },
  ],
  async rows(filters, lang) {
    const [{ items }, services] = await Promise.all([exportOrders(orderFilters.parse(filters)), serviceWords()]);
    return items.map((o) => {
      const extra = o as typeof o & Partial<Record<"contactPhone" | "company" | "teamName" | "teamArea" | "vehicleName" | "discountGross" | "scheduledSecondDate", string | null>>;
      return {
        reference: o.reference,
        createdAt: iso(o.createdAt),
        // The pill the dashboard shows: a confirmed order says how far its payment has come.
        status: orderStatusWord(o, lang),
        customer: o.contactName,
        company: extra.company ?? null,
        email: o.contactEmail,
        phone: extra.contactPhone ?? null,
        service: word(services, o.serviceType, lang),
        jobDate: [o.scheduledDate, extra.scheduledSecondDate].filter((d): d is string => Boolean(d)).sort()[0] ?? null,
        team: [extra.teamName, extra.teamArea].filter(Boolean).join(" · ") || null,
        vehicle: extra.vehicleName ?? null,
        discount: num(extra.discountGross) || null,
        total: billed(o),
        paid: num(o.paidAmount),
      };
    });
  },
};

const reportFilters = z.object({
  days: z.coerce.number().int().min(7).max(400).optional(),
  from: calendarDay.optional(),
  to: calendarDay.optional(),
});

const reports: Dataset = {
  page: "reports",
  permission: "payments.read",
  filters: reportFilters,
  columns: [
    { key: "reference", label: w("Auftrag", "Order", "الطلب", "Sipariş") },
    C.created,
    C.customer,
    C.company,
    { key: "service", label: w("Leistung", "Service", "الخدمة", "Hizmet") },
    C.status,
    { key: "total", label: w("Gesamt", "Total", "الإجمالي", "Toplam"), type: "money" },
  ],
  async rows(filters, lang) {
    const { days, from, to } = reportFilters.parse(filters);
    const since = from ? new Date(`${from}T00:00:00Z`) : new Date(Date.now() - (days ?? 30) * 864e5);
    const until = to ? new Date(new Date(`${to}T00:00:00Z`).getTime() + 864e5) : null;
    const rows = await db
      .select({
        reference: schema.orders.reference,
        createdAt: schema.orders.createdAt,
        contactName: schema.orders.contactName,
        company: orderCompany,
        serviceType: schema.orders.serviceType,
        status: schema.orders.status,
        totalGross: schema.orders.totalGross,
        cancellationFee: schema.orders.cancellationFee,
      })
      .from(schema.orders)
      .where(until ? and(gte(schema.orders.createdAt, since), lt(schema.orders.createdAt, until)) : gte(schema.orders.createdAt, since))
      .orderBy(desc(schema.orders.createdAt))
      .limit(EXPORT_MAX_ROWS + 1);
    const services = await serviceWords();
    return rows.map((o) => ({
      reference: o.reference,
      createdAt: iso(o.createdAt),
      customer: o.contactName,
      company: o.company?.trim() || null,
      service: word(services, o.serviceType, lang),
      status: word(ORDER_STATUS_LABELS, o.status, lang),
      total: billed(o),
    }));
  },
};

const customerFilters = z.object({ search, type: z.enum(["private", "business"]).optional() });

const customers: Dataset = {
  page: "customers",
  permission: "customers.read",
  filters: customerFilters,
  columns: [
    C.name,
    C.email,
    C.phone,
    { key: "type", label: w("Kundenart", "Customer type", "نوع الزبون", "Müşteri türü") },
    C.company,
    { key: "orders", label: w("Aufträge", "Orders", "عدد الطلبات", "Siparişler"), type: "number" },
    { key: "booked", label: w("Gebuchter Wert", "Booked value", "قيمة الحجوزات", "Rezervasyon değeri"), type: "money" },
    { key: "lastOrder", label: w("Letzter Auftrag", "Last order", "آخر طلب", "Son sipariş"), type: "datetime" },
    { key: "account", label: w("Kundenkonto", "Account", "لديه حساب", "Hesap"), type: "text" },
  ],
  async rows(filters, lang) {
    // Exactly the Customers page's list: everyone who booked (by email), plus
    // the accounts that have not booked yet.
    const { search: term, type } = customerFilters.parse(filters);
    const { customers } = await listCustomers(term);
    return customers.filter((c) => !type || c.type === type).map((c) => ({
      name: c.name,
      email: c.email,
      phone: c.phone || null,
      type: word(CUSTOMER_TYPE, c.type, lang),
      company: c.company || null,
      orders: c.orders,
      booked: num(c.bookedValue),
      lastOrder: c.lastOrderAt,
      account: yesNo(c.hasAccount, lang),
    }));
  },
};

const quoteFilters = z.object({
  status: z.enum(["request", "visit", "sent", "accepted", "declined"]).optional(),
  /** Leave declined quotes out, as the page's "All" tab does. */
  open: z.boolean().optional(),
  search,
});

const quotes: Dataset = {
  page: "quotes",
  permission: "quotes.read",
  filters: quoteFilters,
  columns: [
    { key: "number", label: w("Angebot", "Quote", "عرض السعر", "Teklif") },
    C.created,
    C.status,
    C.customer,
    C.company,
    C.email,
    C.phone,
    { key: "address", label: w("Adresse", "Address", "العنوان", "Adres") },
    { key: "service", label: w("Leistung", "Service", "الخدمة", "Hizmet") },
    { key: "visitDate", label: w("Besichtigung", "Site visit", "موعد المعاينة", "Keşif"), type: "date" },
    { key: "net", label: w("Netto", "Net", "الصافي", "Net"), type: "money" },
    { key: "gross", label: w("Brutto", "Gross", "الإجمالي", "Brüt"), type: "money" },
  ],
  async rows(filters, lang) {
    const { status, open, search: term } = quoteFilters.parse(filters);
    const q = schema.salesQuotes;
    const conditions: SQL[] = [];
    if (status) conditions.push(eq(q.status, status));
    if (open) conditions.push(ne(q.status, "declined"));
    if (term) conditions.push(or(ilike(q.number, like(term)), ilike(q.customerName, like(term)), ilike(q.customerEmail, like(term)), ilike(q.company, like(term)))!);
    const rows = await db
      .select()
      .from(q)
      .where(conditions.length ? and(...conditions) : undefined)
      .orderBy(desc(q.createdAt))
      .limit(EXPORT_MAX_ROWS + 1);
    const services = await serviceWords();
    return rows.map((r) => {
      const net = r.lines.reduce((sum, line) => sum + line.qty * line.unitNet, 0);
      const gross = net * (1 + (Number(r.vatRate) || 0) / 100);
      return {
        number: r.number,
        createdAt: iso(r.createdAt),
        status: word(QUOTE_STATUS_LABELS, r.status, lang),
        customer: r.customerName,
        company: r.company,
        email: r.customerEmail,
        phone: r.customerPhone,
        address: r.address,
        service: word(services, r.service, lang),
        visitDate: r.visitDate,
        net: Math.round(net * 100) / 100,
        gross: Math.round(gross * 100) / 100,
      };
    });
  },
};

const inboxFilters = z.object({
  kind: z.enum(["contact", "business", "partner", "job"]).optional(),
  status: z.enum(["new", "read", "replied", "closed"]).optional(),
  /** Leave closed messages out, as the inbox's own tabs do. */
  open: z.boolean().optional(),
  search,
});

const inbox: Dataset = {
  page: "inbox",
  permission: "messages.read",
  filters: inboxFilters,
  columns: [
    C.created,
    { key: "kind", label: w("Art", "Kind", "النوع", "Tür") },
    C.status,
    C.name,
    C.company,
    C.email,
    C.phone,
    { key: "message", label: w("Nachricht", "Message", "الرسالة", "Mesaj") },
  ],
  async rows(filters, lang) {
    const { kind, status, open, search: term } = inboxFilters.parse(filters);
    const l = schema.leads;
    const conditions: SQL[] = [];
    if (kind) conditions.push(eq(l.kind, kind));
    if (status) conditions.push(eq(l.status, status));
    if (open) conditions.push(ne(l.status, "closed"));
    if (term) conditions.push(or(ilike(l.name, like(term)), ilike(l.email, like(term)), ilike(l.company, like(term)), ilike(l.message, like(term)))!);
    const rows = await db
      .select()
      .from(l)
      .where(conditions.length ? and(...conditions) : undefined)
      .orderBy(desc(l.createdAt))
      .limit(EXPORT_MAX_ROWS + 1);
    return rows.map((r) => ({
      createdAt: iso(r.createdAt),
      kind: word(LEAD_KIND, r.kind, lang),
      status: word(LEAD_STATUS_LABELS, r.status, lang),
      name: r.name,
      company: r.company,
      email: r.email,
      phone: r.phone,
      message: r.message,
    }));
  },
};

const invoiceFilters = z.object({ status: z.enum(["draft", "sent", "overdue", "paid", "cancelled"]).optional(), search });

const invoices: Dataset = {
  page: "invoices",
  permission: "payments.read",
  filters: invoiceFilters,
  columns: [
    { key: "number", label: w("Rechnung", "Invoice", "الفاتورة", "Fatura") },
    C.order,
    C.status,
    { key: "issueDate", label: w("Rechnungsdatum", "Invoice date", "تاريخ الفاتورة", "Fatura tarihi"), type: "date" },
    { key: "dueDate", label: w("Fällig", "Due", "تاريخ الاستحقاق", "Vade"), type: "date" },
    C.customer,
    C.company,
    { key: "net", label: w("Netto", "Net", "الصافي", "Net"), type: "money" },
    { key: "vat", label: w("MwSt.", "VAT", "الضريبة", "KDV"), type: "money" },
    { key: "gross", label: w("Brutto", "Gross", "الإجمالي", "Brüt"), type: "money" },
    { key: "paidAt", label: w("Bezahlt am", "Paid on", "تاريخ الدفع", "Ödeme tarihi"), type: "datetime" },
  ],
  async rows(filters, lang) {
    const { status, search: term } = invoiceFilters.parse(filters);
    const i = schema.invoices;
    const conditions: SQL[] = [];
    if (status === "overdue" || status === "sent") conditions.push(eq(i.status, "sent"));
    else if (status) conditions.push(eq(i.status, status));
    if (term) {
      conditions.push(
        or(ilike(i.number, like(term)), ilike(schema.orders.reference, like(term)), sql`${i.customer}->>'name' ilike ${like(term)}`, sql`${i.customer}->>'company' ilike ${like(term)}`)!,
      );
    }
    const rows = await db
      .select({ invoice: i, reference: schema.orders.reference })
      .from(i)
      .innerJoin(schema.orders, eq(schema.orders.id, i.orderId))
      .where(conditions.length ? and(...conditions) : undefined)
      .orderBy(desc(i.createdAt))
      .limit(EXPORT_MAX_ROWS + 1);
    return rows
      .filter(({ invoice }) => !status || stateOf(invoice) === status)
      .map(({ invoice, reference }) => ({
        number: invoice.number,
        order: reference,
        status: word(INVOICE_STATUS_LABELS, stateOf(invoice), lang),
        issueDate: invoice.issueDate,
        dueDate: invoice.dueDate,
        customer: invoice.customer.name,
        company: invoice.customer.company ?? null,
        net: num(invoice.netAmount),
        vat: num(invoice.vatAmount),
        gross: num(invoice.totalGross),
        paidAt: iso(invoice.paidAt),
      }));
  },
};

const claimFilters = z.object({ status: z.enum(["reported", "checking", "insurer", "resolved", "rejected"]).optional() });

const claims: Dataset = {
  page: "claims",
  permission: "complaints.read",
  filters: claimFilters,
  columns: [
    C.created,
    C.order,
    C.status,
    { key: "item", label: w("Gegenstand", "Item", "الغرض المتضرر", "Eşya") },
    { key: "description", label: w("Beschreibung", "Description", "الوصف", "Açıklama") },
    { key: "claimed", label: w("Gefordert", "Claimed", "المبلغ المطالب به", "Talep edilen"), type: "money" },
    { key: "approved", label: w("Erstattet", "Approved", "المبلغ المعتمد", "Onaylanan"), type: "money" },
    { key: "solution", label: w("Lösung", "Solution", "الحل", "Çözüm") },
  ],
  async rows(filters, lang) {
    const { status } = claimFilters.parse(filters);
    const c = schema.damageClaims;
    const rows = await db
      .select({ claim: c, reference: schema.orders.reference })
      .from(c)
      .leftJoin(schema.orders, eq(schema.orders.id, c.orderId))
      .where(status ? eq(c.status, status) : undefined)
      .orderBy(desc(c.createdAt))
      .limit(EXPORT_MAX_ROWS + 1);
    return rows.map(({ claim, reference }) => ({
      createdAt: iso(claim.createdAt),
      order: reference,
      status: word(CLAIM_STATUS_LABELS, claim.status, lang),
      item: claim.item,
      description: claim.description,
      claimed: num(claim.claimedAmount),
      approved: num(claim.approvedAmount),
      solution: claim.solution,
    }));
  },
};

const reviewFilters = z.object({
  /** waiting: not yet looked at · published: on the website · hidden: kept off it. */
  state: z.enum(["waiting", "published", "hidden"]).optional(),
});

const reviews: Dataset = {
  page: "reviews",
  permission: "reviews.read",
  filters: reviewFilters,
  columns: [
    C.created,
    C.order,
    C.customer,
    { key: "rating", label: w("Sterne", "Stars", "التقييم", "Yıldız"), type: "number" },
    { key: "comment", label: w("Kommentar", "Comment", "التعليق", "Yorum") },
    { key: "published", label: w("Veröffentlicht", "Published", "منشور", "Yayında") },
    { key: "reply", label: w("Antwort", "Reply", "الرد", "Yanıt") },
  ],
  async rows(filters, lang) {
    const { state } = reviewFilters.parse(filters);
    const r = schema.reviews;
    const condition =
      state === "published"
        ? eq(r.isPublished, true)
        : state === "hidden"
          ? and(eq(r.isPublished, false), isNotNull(r.hiddenAt))
          : state === "waiting"
            ? and(eq(r.isPublished, false), isNull(r.hiddenAt))
            : undefined;
    const rows = await db
      .select({ review: r, reference: schema.orders.reference, customer: schema.orders.contactName })
      .from(r)
      .innerJoin(schema.orders, eq(schema.orders.id, r.orderId))
      .where(condition)
      .orderBy(desc(r.createdAt))
      .limit(EXPORT_MAX_ROWS + 1);
    return rows.map(({ review, reference, customer }) => ({
      createdAt: iso(review.createdAt),
      order: reference,
      customer,
      rating: review.rating,
      comment: review.comment,
      published: yesNo(review.isPublished, lang),
      reply: review.adminReply,
    }));
  },
};

const staff: Dataset = {
  page: "staff",
  permission: "orders.assign",
  filters: z.object({}),
  columns: [
    C.name,
    { key: "role", label: w("Funktion", "Role", "الوظيفة", "Görev") },
    { key: "team", label: w("Team", "Team", "الفريق", "Ekip") },
    C.phone,
    C.email,
    { key: "licence", label: w("Führerschein", "Licence", "رخصة القيادة", "Ehliyet") },
    C.status,
    C.active,
  ],
  async rows(_filters, lang) {
    const e = schema.employees;
    const rows = await db
      .select({ employee: e, team: schema.teams.name })
      .from(e)
      .leftJoin(schema.teams, eq(schema.teams.id, e.teamId))
      .orderBy(asc(e.fullName))
      .limit(EXPORT_MAX_ROWS + 1);
    // Settings may rename a role or status, or add its own: its label wins.
    const named = new Map(
      (await db.select().from(schema.crewOptions)).filter((o) => o.label).map((o) => [`${o.kind}:${o.key}`, o.label!]),
    );
    return rows.map(({ employee, team }) => ({
      name: employee.fullName,
      role: named.get(`role:${employee.role}`) ?? word(EMPLOYEE_ROLE, employee.role, lang),
      team,
      phone: employee.phone,
      email: employee.email,
      licence: employee.licence,
      status: named.get(`status:${employee.status}`) ?? word(EMPLOYEE_STATUS, employee.status, lang),
      active: yesNo(employee.isActive, lang),
    }));
  },
};

const users: Dataset = {
  page: "users",
  permission: "users.read",
  filters: z.object({}),
  columns: [
    C.name,
    C.email,
    { key: "access", label: w("Zugriff", "Access", "الصلاحية", "Erişim") },
    { key: "pages", label: w("Seiten", "Pages", "الصفحات", "Sayfalar") },
    C.active,
    { key: "lastLogin", label: w("Letzte Anmeldung", "Last sign-in", "آخر دخول", "Son giriş"), type: "datetime" },
    C.created,
  ],
  async rows(_filters, lang) {
    const u = schema.users;
    const rows = await db
      .select()
      .from(u)
      .where(ne(u.role, "customer"))
      .orderBy(desc(eq(u.role, "super_admin")), asc(u.createdAt))
      .limit(EXPORT_MAX_ROWS + 1);
    return rows.map((r) => ({
      name: r.fullName,
      email: r.email,
      access: word(ACCOUNT_ROLE, r.role, lang),
      pages: Array.isArray(r.pagePermissions) ? r.pagePermissions.join(", ") : null,
      active: yesNo(r.status === "active", lang),
      lastLogin: iso(r.lastLoginAt),
      createdAt: iso(r.createdAt),
    }));
  },
};

const discounts: Dataset = {
  page: "discounts",
  permission: "discounts.write",
  filters: z.object({}),
  columns: [
    { key: "code", label: w("Code", "Code", "الكود", "Kod") },
    { key: "kind", label: w("Art", "Kind", "النوع", "Tür") },
    { key: "value", label: w("Wert", "Value", "القيمة", "Değer"), type: "number" },
    C.active,
    { key: "validFrom", label: w("Gültig ab", "Valid from", "صالح من", "Geçerlilik başlangıcı"), type: "datetime" },
    { key: "validUntil", label: w("Gültig bis", "Valid until", "صالح حتى", "Geçerlilik bitişi"), type: "datetime" },
    { key: "maxUses", label: w("Max. Nutzungen", "Max uses", "أقصى عدد استخدامات", "Maks. kullanım"), type: "number" },
    { key: "usedCount", label: w("Genutzt", "Used", "عدد الاستخدامات", "Kullanıldı"), type: "number" },
    { key: "minOrder", label: w("Mindestwert", "Minimum order", "الحد الأدنى للطلب", "Asgari sipariş"), type: "money" },
  ],
  async rows(_filters, lang) {
    const d = schema.discountCodes;
    const rows = await db.select().from(d).orderBy(desc(d.createdAt)).limit(EXPORT_MAX_ROWS + 1);
    return rows.map((r) => ({
      code: r.code,
      kind: r.kind === "percentage" ? w("Prozent", "Percent", "نسبة مئوية", "Yüzde")[lang] : w("Festbetrag", "Fixed amount", "مبلغ ثابت", "Sabit tutar")[lang],
      value: num(r.value),
      active: yesNo(r.isActive, lang),
      validFrom: iso(r.validFrom),
      validUntil: iso(r.validUntil),
      maxUses: r.maxUses,
      usedCount: r.usedCount,
      minOrder: num(r.minOrderValue),
    }));
  },
};

const catalogFilters = z.object({ kind: z.enum(["furniture", "cleaning", "special"]).optional() });

const catalog: Dataset = {
  page: "catalog",
  permission: "catalog.write",
  filters: catalogFilters,
  columns: [
    { key: "kind", label: w("Art", "Kind", "النوع", "Tür") },
    { key: "category", label: w("Kategorie", "Category", "الفئة", "Kategori") },
    C.name,
    { key: "price", label: w("Preis", "Price", "السعر", "Fiyat"), type: "money" },
    { key: "disposalPrice", label: w("Entsorgungspreis", "Disposal price", "سعر الإزالة", "Tasfiye fiyatı"), type: "money" },
    { key: "assemblyPrice", label: w("Aufbau", "Assembly", "التركيب", "Montaj"), type: "money" },
    { key: "disassemblyPrice", label: w("Abbau", "Disassembly", "الفك", "Söküm"), type: "money" },
    { key: "volume", label: w("Volumen (m³)", "Volume (m³)", "الحجم (م³)", "Hacim (m³)"), type: "number" },
    C.active,
  ],
  async rows(filters, lang) {
    const { kind } = catalogFilters.parse(filters);
    const c = schema.catalogItems;
    const rows = await db.select().from(c).where(kind ? eq(c.kind, kind) : undefined).orderBy(asc(c.kind), asc(c.category), asc(c.sortOrder), asc(c.name)).limit(EXPORT_MAX_ROWS + 1);
    return rows.map((r) => ({
      kind: r.kind,
      category: r.category,
      name: r.name,
      price: num(r.price),
      disposalPrice: num(r.disposalPrice),
      assemblyPrice: num(r.assemblyPrice),
      disassemblyPrice: num(r.disassemblyPrice),
      volume: num(r.volumeM3),
      active: yesNo(r.isActive, lang),
    }));
  },
};

const applicationFilters = z.object({ jobId: z.string().uuid().optional(), status: z.enum(APPLICATION_STATUSES).optional() });

const applications: Dataset = {
  page: "jobs",
  permission: "content.write",
  filters: applicationFilters,
  columns: [
    C.created,
    { key: "job", label: w("Stelle", "Job", "الوظيفة", "İlan") },
    { key: "firstName", label: w("Vorname", "First name", "الاسم الأول", "Ad") },
    { key: "lastName", label: w("Nachname", "Last name", "اسم العائلة", "Soyad") },
    C.status,
    { key: "interviewAt", label: w("Gespräch", "Interview", "المقابلة", "Görüşme"), type: "datetime" },
    C.email,
    C.phone,
    { key: "address", label: w("Adresse", "Address", "العنوان", "Adres") },
    { key: "message", label: w("Nachricht", "Message", "الرسالة", "Mesaj") },
    { key: "files", label: w("Dateien", "Files", "الملفات", "Dosyalar"), type: "number" },
  ],
  async rows(filters, lang) {
    const { jobId, status } = applicationFilters.parse(filters);
    const a = schema.jobApplications;
    const rows = await db
      .select()
      .from(a)
      .where(and(jobId ? eq(a.jobId, jobId) : undefined, status ? eq(a.status, status) : undefined))
      .orderBy(desc(a.createdAt))
      .limit(EXPORT_MAX_ROWS + 1);
    return rows.map((r) => ({
      createdAt: iso(r.createdAt),
      job: r.jobTitle,
      firstName: r.firstName,
      lastName: r.lastName,
      status: applicationStatusLabel(r.status, lang),
      interviewAt: r.interviewAt ? iso(r.interviewAt) : null,
      email: r.email,
      phone: r.phone,
      address: r.address,
      message: r.message,
      files: r.files.length,
    }));
  },
};

const auditFilters = z.object({
  kind: z.enum(AUDIT_KINDS).optional(),
  actorId: z.string().uuid().optional(),
  from: z.string().datetime({ offset: true }).optional(),
  to: z.string().datetime({ offset: true }).optional(),
  search,
});

const audit: Dataset = {
  page: "logs",
  permission: "audit.read",
  filters: auditFilters,
  columns: [
    { key: "at", label: w("Zeitpunkt", "Time", "الوقت", "Zaman"), type: "datetime" },
    { key: "user", label: w("Benutzer", "User", "المستخدم", "Kullanıcı") },
    C.email,
    { key: "action", label: w("Aktion", "Action", "العملية", "İşlem") },
    { key: "item", label: w("Betroffen", "Affected item", "العنصر المتأثر", "Etkilenen öğe") },
    { key: "changes", label: w("Änderungen", "Changes", "التغييرات", "Değişiklikler") },
  ],
  async rows(filters) {
    const query = auditFilters.parse(filters);
    const a = schema.auditLogs;
    const conditions: SQL[] = [BY_STAFF];
    if (query.kind) conditions.push(kindCondition(query.kind));
    if (query.actorId) conditions.push(eq(a.actorId, query.actorId));
    if (query.from) conditions.push(gte(a.createdAt, new Date(query.from)));
    if (query.to) conditions.push(lt(a.createdAt, new Date(query.to)));
    if (query.search) {
      const term = like(query.search);
      conditions.push(or(ilike(a.action, term), ilike(a.entityType, term), ilike(a.entityId, term), ilike(a.entityLabel, term), ilike(a.actorEmail, term), ilike(a.actorName, term), ilike(schema.users.fullName, term))!);
    }
    const rows = await db
      .select({ entry: a, name: sql<string | null>`coalesce(${a.actorName}, ${schema.users.fullName})` })
      .from(a)
      .leftJoin(schema.users, eq(schema.users.id, a.actorId))
      .where(and(...conditions))
      .orderBy(desc(a.createdAt), desc(a.id))
      .limit(EXPORT_MAX_ROWS + 1);
    return rows.map(({ entry, name }) => ({
      at: iso(entry.createdAt),
      user: name,
      email: entry.actorEmail,
      action: entry.action,
      item: [entry.entityType, entry.entityLabel ?? entry.entityId].filter(Boolean).join(" "),
      changes: entry.changes,
    }));
  },
};

export const DATASETS = {
  orders,
  reports,
  customers,
  quotes,
  inbox,
  invoices,
  claims,
  reviews,
  staff,
  users,
  discounts,
  catalog,
  applications,
  audit,
} as const satisfies Record<string, Dataset>;

export type DatasetKey = keyof typeof DATASETS;

export const DATASET_KEYS = Object.keys(DATASETS) as DatasetKey[];

export function isDatasetKey(value: unknown): value is DatasetKey {
  return typeof value === "string" && Object.hasOwn(DATASETS, value);
}

/**
 * A dataset's filters, validated and in their stored form: defaults applied,
 * absent keys dropped, so the filters an approval was granted for compare
 * equal to the ones the download asks with.
 */
export function normaliseFilters(dataset: DatasetKey, raw: unknown): Record<string, unknown> | null {
  const parsed = DATASETS[dataset].filters.safeParse(raw ?? {});
  if (!parsed.success) return null;
  return Object.fromEntries(Object.entries(parsed.data).filter(([, value]) => value !== undefined && value !== ""));
}
