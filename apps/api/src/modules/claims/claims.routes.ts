import { DAMAGE_DOCUMENT_KEYS, IMAGE_UPLOAD_MAX_BYTES, assessDamageCase, can, checkMediaUpload } from "@mon/core";
import { db, schema } from "@mon/db";
import { orderCompany } from "../orders/company.js";
import type { DamageCaseFile } from "@mon/db/schema";
import { and, asc, desc, eq, ilike, inArray, ne, or, sql, type SQL } from "drizzle-orm";
import { Router, type RequestHandler } from "express";
import multer from "multer";
import { z } from "zod";

import { AppError } from "../../lib/errors.js";
import { PDF_EXCEL_AND_PHOTOS, detectOfficeFile, officeFileName } from "../../lib/office-files.js";
import { storeUpload, uploadsEnabled, uploadsUnavailable } from "../../lib/upload-storage.js";
import { asyncHandler } from "../../middleware/error-handler.js";
import { uploadRateLimit } from "../../middleware/rate-limit.js";
import { requireAuth } from "../../middleware/require-auth.js";
import { requirePermission } from "../../middleware/require-permission.js";
import { validate, validatedParams, validatedQuery } from "../../middleware/validate.js";
import { consumeExportApproval, ownerApprovalRequired } from "../approvals/approvals.service.js";
import { recordAudit } from "../audit/audit.service.js";
import { resolveExportDocument } from "../exports/documents.js";
import { loadCompany } from "../invoices/invoice-company.js";
import { businessToday } from "../invoices/invoices.service.js";
import { caseFileSchema, renderDamageReportPdf, type CaseFileInput } from "./claim-file.js";

const { damageClaimFiles, damageClaims, documentCounters, orders, users } = schema;

/**
 * Damage cases, from first report to solution.
 *
 * reported → checking → insurer → resolved · rejected
 *
 * Staff open and work cases from the dashboard; a signed-in customer reports
 * damage on one of their own orders from their account, which opens a case
 * with the source "customer". The crew page reports with the source "crew"
 * through the same staff endpoint.
 */
export const claimsRouter: Router = Router();

claimsRouter.use(requireAuth);

export const CLAIM_STATUSES = ["reported", "checking", "insurer", "resolved", "rejected"] as const;
export const CLAIM_SOURCES = ["customer", "crew", "team"] as const;
export const CLAIM_SOLUTIONS = ["none", "repair", "compensation", "replacement"] as const;

interface ClaimNote {
  at: string;
  text: string;
  by?: string;
}

/**
 * The notes timeline.
 *
 * `damage_claims.notes` is a text column, and the prototype keeps a dated list
 * of notes; the list is stored there as JSON. Anything that is not such a list
 * (a note written before this screen existed) reads as one note from the day
 * the case was opened, so nothing already written is lost.
 */
function readNotes(raw: string | null, createdAt: Date): ClaimNote[] {
  if (!raw?.trim()) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      return parsed
        .filter((n): n is { at: unknown; text: unknown; by?: unknown } => !!n && typeof n === "object")
        .map((n) => ({
          at: typeof n.at === "string" ? n.at : createdAt.toISOString(),
          text: typeof n.text === "string" ? n.text : "",
          ...(typeof n.by === "string" ? { by: n.by } : {}),
        }))
        .filter((n) => n.text);
    }
  } catch {
    // Plain text, handled below.
  }
  return [{ at: createdAt.toISOString(), text: raw }];
}

/** "1.240,50", "1240.5", 1240.5 → "1240.50"; empty → null. */
function money(value: string | number | null | undefined): string | null {
  if (value === null || value === undefined) return null;
  let text = String(value).trim().replace(/\s|€/g, "");
  if (!text) return null;
  // A German amount with thousands dots and a decimal comma.
  if (/^\d{1,3}(\.\d{3})+(,\d+)?$/.test(text)) text = text.replace(/\./g, "");
  const n = Number.parseFloat(text.replace(",", "."));
  if (!Number.isFinite(n) || n < 0 || n >= 1e8) throw AppError.badRequest("Enter a valid amount.");
  return n.toFixed(2);
}

const amount = z.union([z.number(), z.string().max(30)]).nullable().optional();

/** A photo is a link: an uploaded file's URL or one pasted from elsewhere. */
const photo = z
  .string()
  .trim()
  .max(2000)
  .refine((u) => /^https?:\/\/\S+$/i.test(u) || /^\/[^\s/]\S*$/.test(u), "Expected an image URL.");

const claimColumns = {
  id: damageClaims.id,
  caseNumber: damageClaims.caseNumber,
  caseFile: damageClaims.caseFile,
  orderId: damageClaims.orderId,
  orderReference: orders.reference,
  customerName: orders.contactName,
  customerEmail: orders.contactEmail,
  customerPhone: orders.contactPhone,
  orderOrigin: orders.originAddress,
  orderDestination: orders.destinationAddress,
  orderDate: orders.scheduledDate,
  source: damageClaims.source,
  status: damageClaims.status,
  item: damageClaims.item,
  description: damageClaims.description,
  photos: damageClaims.photos,
  claimedAmount: damageClaims.claimedAmount,
  approvedAmount: damageClaims.approvedAmount,
  solution: damageClaims.solution,
  notes: damageClaims.notes,
  reportedBy: damageClaims.reportedBy,
  reporterName: users.fullName,
  createdAt: damageClaims.createdAt,
  updatedAt: damageClaims.updatedAt,
};

function selectClaims() {
  return db
    .select(claimColumns)
    .from(damageClaims)
    .leftJoin(orders, eq(orders.id, damageClaims.orderId))
    .leftJoin(users, eq(users.id, damageClaims.reportedBy));
}

type ClaimRow = Awaited<ReturnType<typeof selectClaims>>[number];

interface ClaimFileView {
  id: string;
  category: string;
  name: string;
  contentType: string;
  bytes: number;
  uploaderName: string;
  createdAt: Date;
}

async function filesOf(ids: readonly string[]) {
  const out = new Map<string, ClaimFileView[]>();
  if (!ids.length) return out;
  const rows = await db
    .select({ id: damageClaimFiles.id, claimId: damageClaimFiles.claimId, category: damageClaimFiles.category, name: damageClaimFiles.name, contentType: damageClaimFiles.contentType, bytes: damageClaimFiles.bytes, uploaderName: damageClaimFiles.uploaderName, createdAt: damageClaimFiles.createdAt })
    .from(damageClaimFiles)
    .where(inArray(damageClaimFiles.claimId, [...ids]))
    .orderBy(asc(damageClaimFiles.createdAt));
  for (const { claimId, ...file } of rows) out.set(claimId, [...(out.get(claimId) ?? []), file]);
  return out;
}

function present(row: ClaimRow, files: ClaimFileView[] = []) {
  const caseFile = row.caseFile ?? {};
  return {
    ...row,
    caseFile,
    photos: row.photos ?? [],
    notes: readNotes(row.notes, row.createdAt),
    files,
    assessment: assessDamageCase(caseFile, [...files.map((file) => file.category), ...((row.photos ?? []).length ? ["photos"] : [])]),
  };
}

async function loadClaim(id: string) {
  const [row] = await selectClaims().where(eq(damageClaims.id, id)).limit(1);
  if (!row) throw AppError.notFound("Damage case");
  return present(row, (await filesOf([id])).get(id) ?? []);
}

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

async function nextCaseNumber(tx: Tx): Promise<string> {
  const year = Number(businessToday().slice(0, 4));
  const [counter] = await tx
    .insert(documentCounters)
    .values({ kind: "claim", year, last: 1 })
    .onConflictDoUpdate({ target: [documentCounters.kind, documentCounters.year], set: { last: sql`${documentCounters.last} + 1` } })
    .returning({ last: documentCounters.last });
  return `SF-${year}-${String(counter!.last).padStart(4, "0")}`;
}

function cleanCaseFile(file: CaseFileInput): DamageCaseFile {
  const json = JSON.stringify(file, (_key, value: unknown) => (value === "" || value === undefined ? undefined : value));
  return JSON.parse(json) as DamageCaseFile;
}

// ── Staff: the list ──────────────────────────────────────────────────────

const listQuery = z.object({
  status: z.enum(CLAIM_STATUSES).optional(),
  q: z.string().trim().max(100).optional(),
});

claimsRouter.get(
  "/",
  requirePermission("complaints.read"),
  validate({ query: listQuery }),
  asyncHandler(async (req, res) => {
    const { status, q } = validatedQuery<z.infer<typeof listQuery>>(req);
    const where: SQL[] = [];
    if (status) where.push(eq(damageClaims.status, status));
    if (q) {
      const term = `%${q}%`;
      where.push(or(ilike(damageClaims.item, term), ilike(damageClaims.caseNumber, term), ilike(orders.reference, term), ilike(orders.contactName, term))!);
    }

    const rows = await selectClaims()
      .where(where.length ? and(...where) : undefined)
      .orderBy(desc(damageClaims.createdAt))
      .limit(500);
    const files = await filesOf(rows.map((row) => row.id));

    res.json({ claims: rows.map((row) => present(row, files.get(row.id) ?? [])) });
  }),
);

/**
 * Orders a case can be linked to, searched by reference or name. The newest
 * ones that were not called off when nothing is typed, as the prototype's
 * picker offers them.
 */
claimsRouter.get(
  "/orders",
  requirePermission("complaints.read"),
  validate({ query: z.object({ q: z.string().trim().max(100).optional() }) }),
  asyncHandler(async (req, res) => {
    const { q } = validatedQuery<{ q?: string }>(req);
    const term = q ? `%${q}%` : null;

    const rows = await db
      .select({
        id: orders.id,
        reference: orders.reference,
        contactName: orders.contactName,
        status: orders.status,
        serviceType: orders.serviceType,
        scheduledDate: orders.scheduledDate,
      })
      .from(orders)
      .where(
        term
          ? or(ilike(orders.reference, term), ilike(orders.contactName, term), ilike(orders.contactEmail, term))
          : ne(orders.status, "cancelled"),
      )
      .orderBy(desc(orders.createdAt))
      .limit(40);

    res.json({ orders: rows });
  }),
);

// ── Customers: their own reports ────────────────────────────────────────

/**
 * The caller's own damage reports: cases on their orders, or reported by
 * them. The office's notes stay out of it; the decision does not.
 */
claimsRouter.get(
  "/mine",
  asyncHandler(async (req, res) => {
    const me = req.user!.id;
    const rows = await db
      .select({
        id: damageClaims.id,
        orderId: damageClaims.orderId,
        orderReference: orders.reference,
        status: damageClaims.status,
        item: damageClaims.item,
        description: damageClaims.description,
        photos: damageClaims.photos,
        claimedAmount: damageClaims.claimedAmount,
        approvedAmount: damageClaims.approvedAmount,
        solution: damageClaims.solution,
        createdAt: damageClaims.createdAt,
        updatedAt: damageClaims.updatedAt,
      })
      .from(damageClaims)
      .leftJoin(orders, eq(orders.id, damageClaims.orderId))
      .where(or(eq(orders.userId, me), eq(damageClaims.reportedBy, me)))
      .orderBy(desc(damageClaims.createdAt))
      .limit(100);

    res.json({ claims: rows });
  }),
);

// ── Customers: photos for a report ──────────────────────────────────────

/**
 * Whether a report can carry photos here. Asked first, so the account offers
 * "Add photo" only where storage is configured rather than a button that can
 * only fail.
 */
claimsRouter.get("/photos", (_req, res) => {
  res.json({ enabled: uploadsEnabled, maxBytes: IMAGE_UPLOAD_MAX_BYTES });
});

/** One photo, in memory, capped at the photo limit; nothing else in the form. */
const parsePhoto = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: IMAGE_UPLOAD_MAX_BYTES, files: 1, fields: 0, parts: 1 },
}).single("file");

const receivePhoto: RequestHandler = (req, res, next) => {
  parsePhoto(req, res, (error: unknown) => {
    if (!error) return next();
    if (error instanceof multer.MulterError) {
      return next(
        error.code === "LIMIT_FILE_SIZE"
          ? new AppError("PAYLOAD_TOO_LARGE", 413, `The photo is larger than ${Math.round(IMAGE_UPLOAD_MAX_BYTES / (1024 * 1024))} MB.`)
          : AppError.badRequest('Send exactly one photo, in a form field named "file".'),
      );
    }
    next(AppError.badRequest("The upload could not be read."));
  });
};

/**
 * Stores a photo for a damage report and returns its URL, which the report
 * (POST /) then carries in `photos`. Any signed-in account may upload: the
 * report itself is what checks the order is theirs. Photos only, decided by
 * the bytes; the same per-user limit as the dashboard's uploads.
 */
claimsRouter.post(
  "/photos",
  uploadRateLimit,
  (_req, _res, next) => next(uploadsEnabled ? undefined : uploadsUnavailable()),
  receivePhoto,
  asyncHandler(async (req, res) => {
    if (!req.file) throw AppError.badRequest('Send the photo in a form field named "file".');

    const checked = checkMediaUpload(req.file.buffer, "image");
    if (!checked.ok) {
      throw checked.reason === "too_large"
        ? new AppError("PAYLOAD_TOO_LARGE", 413, `The photo is larger than ${Math.round(IMAGE_UPLOAD_MAX_BYTES / (1024 * 1024))} MB.`)
        : checked.reason === "empty"
          ? AppError.badRequest("The file is empty.")
          : new AppError("UNSUPPORTED_MEDIA_TYPE", 415, "Only JPEG, PNG, WebP and AVIF photos can be uploaded.");
    }

    const { key, url } = await storeUpload(req.file.buffer, checked.format);

    await recordAudit({
      actor: { id: req.user!.id, email: req.user!.email },
      action: "claim.photo_uploaded",
      entityType: "upload",
      entityId: key,
      changes: { contentType: checked.format.contentType, bytes: req.file.size },
      ipAddress: req.ip,
      requestId: req.requestId,
    });

    res.status(201).json({ url });
  }),
);

const idParam = z.object({ id: z.string().uuid() });

claimsRouter.get(
  "/:id",
  requirePermission("complaints.read"),
  validate({ params: idParam }),
  asyncHandler(async (req, res) => {
    res.json({ claim: await loadClaim(validatedParams<{ id: string }>(req).id) });
  }),
);

// ── Opening a case ───────────────────────────────────────────────────────

/**
 * Opens a damage case. The route below uses it for staff and customers; the
 * crew page (whose people sign in with a PIN, not as users) can call it with
 * `source: "crew"` and a system actor naming the employee. The order, when
 * given, must already have been checked by the caller.
 */
export async function openClaim(input: {
  orderId: string | null;
  source: (typeof CLAIM_SOURCES)[number];
  status?: (typeof CLAIM_STATUSES)[number] | undefined;
  item: string;
  description?: string | null | undefined;
  photos?: string[] | undefined;
  claimedAmount?: string | number | null | undefined;
  approvedAmount?: string | number | null | undefined;
  solution?: (typeof CLAIM_SOLUTIONS)[number] | undefined;
  caseFile?: CaseFileInput | undefined;
  reportedBy?: string | null | undefined;
  actor: { id?: string | undefined; email?: string | undefined; name?: string | undefined; isSystem?: boolean };
  ipAddress?: string | undefined;
  requestId?: string | undefined;
}): Promise<string> {
  const now = new Date();
  const description = input.description?.trim() || null;
  const notes: ClaimNote[] = description ? [{ at: now.toISOString(), text: description }] : [];

  const created = await db.transaction(async (tx) => {
    const caseNumber = await nextCaseNumber(tx);
    const [row] = await tx
      .insert(damageClaims)
      .values({
        caseNumber,
        caseFile: input.caseFile ? cleanCaseFile(input.caseFile) : {},
        orderId: input.orderId,
        source: input.source,
        status: input.status ?? "reported",
        item: input.item.trim(),
        description,
        photos: input.photos ?? [],
        claimedAmount: money(input.claimedAmount),
        approvedAmount: money(input.approvedAmount),
        solution: input.solution ?? "none",
        notes: notes.length ? JSON.stringify(notes) : null,
        reportedBy: input.reportedBy ?? null,
        createdAt: now,
        updatedAt: now,
      })
      .returning({ id: damageClaims.id, caseNumber: damageClaims.caseNumber });
    await recordAudit({
      actor: input.actor,
      action: "claim.created",
      entityType: "damage_claim",
      entityId: row!.id,
      entityLabel: caseNumber,
      changes: { orderId: input.orderId, item: input.item, source: input.source },
      ipAddress: input.ipAddress,
      requestId: input.requestId,
    }, tx);
    return row!;
  });

  return created.id;
}

const createBody = z.object({
  orderId: z.string().uuid().nullable().optional(),
  item: z.string().trim().min(1).max(200),
  description: z.string().trim().max(4000).optional(),
  photos: z.array(photo).max(12).optional(),
  claimedAmount: amount,
  // Staff only; a customer's report always starts as "reported" from "customer".
  source: z.enum(CLAIM_SOURCES).optional(),
  status: z.enum(CLAIM_STATUSES).optional(),
  solution: z.enum(CLAIM_SOLUTIONS).optional(),
  approvedAmount: amount,
  caseFile: caseFileSchema.optional(),
});

/**
 * One endpoint for both sides. Staff who may work cases open one for any
 * order (or none); anyone else is a customer reporting damage on an order of
 * their own, which is checked here, server-side.
 */
claimsRouter.post(
  "/",
  validate({ body: createBody }),
  asyncHandler(async (req, res) => {
    const body = req.body as z.infer<typeof createBody>;
    const me = req.user!;
    const staff = !!req.verifiedRole && can(req.verifiedRole, "complaints.write");

    if (!staff) {
      if (!body.orderId) throw AppError.badRequest("Choose the order the damage happened on.");
      const [order] = await db.select({ userId: orders.userId }).from(orders).where(eq(orders.id, body.orderId)).limit(1);
      if (!order || order.userId !== me.id) throw AppError.notFound("Order");
    } else if (body.orderId) {
      const [order] = await db.select({ id: orders.id }).from(orders).where(eq(orders.id, body.orderId)).limit(1);
      if (!order) throw AppError.notFound("Order");
    }

    const id = await openClaim({
      orderId: body.orderId ?? null,
      source: staff ? (body.source ?? "team") : "customer",
      status: staff ? body.status : "reported",
      item: body.item,
      description: body.description,
      photos: body.photos,
      claimedAmount: body.claimedAmount,
      approvedAmount: staff ? body.approvedAmount : null,
      solution: staff ? body.solution : "none",
      caseFile: staff ? body.caseFile : undefined,
      reportedBy: me.id,
      actor: { id: me.id, email: me.email },
      ipAddress: req.ip,
      requestId: req.requestId,
    });
    const claim = await loadClaim(id);
    // A customer gets their report back without the office's side of it.
    res.status(201).json({ claim: staff ? claim : { ...claim, notes: [], reporterName: null } });
  }),
);

// ── Working a case ───────────────────────────────────────────────────────

const patchBody = z
  .object({
    orderId: z.string().uuid().nullable(),
    source: z.enum(CLAIM_SOURCES),
    status: z.enum(CLAIM_STATUSES),
    item: z.string().trim().min(1).max(200),
    description: z.string().trim().max(4000),
    photos: z.array(photo).max(12),
    claimedAmount: amount,
    approvedAmount: amount,
    solution: z.enum(CLAIM_SOLUTIONS),
    caseFile: caseFileSchema,
    /** Appends a dated note to the timeline. */
    addNote: z.string().trim().min(1).max(2000),
  })
  .partial();

claimsRouter.patch(
  "/:id",
  requirePermission("complaints.write"),
  validate({ params: idParam, body: patchBody }),
  asyncHandler(async (req, res) => {
    const id = validatedParams<{ id: string }>(req).id;
    const body = req.body as z.infer<typeof patchBody>;

    const [before] = await db.select().from(damageClaims).where(eq(damageClaims.id, id)).limit(1);
    if (!before) throw AppError.notFound("Damage case");

    if (body.orderId) {
      const [order] = await db.select({ id: orders.id }).from(orders).where(eq(orders.id, body.orderId)).limit(1);
      if (!order) throw AppError.notFound("Order");
    }

    const patch: Partial<typeof damageClaims.$inferInsert> = { updatedAt: new Date() };
    if (body.orderId !== undefined) patch.orderId = body.orderId;
    if (body.source !== undefined) patch.source = body.source;
    if (body.status !== undefined) patch.status = body.status;
    if (body.item !== undefined) patch.item = body.item;
    if (body.description !== undefined) patch.description = body.description || null;
    if (body.photos !== undefined) patch.photos = body.photos;
    if (body.claimedAmount !== undefined) patch.claimedAmount = money(body.claimedAmount);
    if (body.approvedAmount !== undefined) patch.approvedAmount = money(body.approvedAmount);
    if (body.solution !== undefined) patch.solution = body.solution;
    if (body.caseFile !== undefined) {
      patch.caseFile = cleanCaseFile(body.caseFile);
      if (body.claimedAmount === undefined && patch.caseFile.items?.length) {
        patch.claimedAmount = assessDamageCase(patch.caseFile).itemsTotal.toFixed(2);
      }
    }

    // Before/after of what actually changed, for the audit trail.
    const changes: Record<string, unknown> = {};
    for (const field of ["orderId", "source", "status", "item", "description", "photos", "claimedAmount", "approvedAmount", "solution"] as const) {
      if (!(field in patch)) continue;
      const from = before[field];
      const to = patch[field];
      if (JSON.stringify(from) !== JSON.stringify(to)) changes[field] = { from, to };
    }
    if (patch.caseFile) {
      const before_ = (before.caseFile ?? {}) as Record<string, unknown>;
      const after_ = patch.caseFile as Record<string, unknown>;
      const sections = [...new Set([...Object.keys(before_), ...Object.keys(after_)])].filter((key) => JSON.stringify(before_[key]) !== JSON.stringify(after_[key]));
      if (sections.length) changes.caseFile = sections;
    }

    if (body.addNote) {
      const notes = readNotes(before.notes, before.createdAt);
      notes.push({ at: new Date().toISOString(), text: body.addNote, by: req.user!.email });
      patch.notes = JSON.stringify(notes);
      changes.note = body.addNote;
    }

    await db.update(damageClaims).set(patch).where(eq(damageClaims.id, id));

    if (Object.keys(changes).length) {
      await recordAudit({
        actor: { id: req.user!.id, email: req.user!.email },
        action: "claim.updated",
        entityType: "damage_claim",
        entityId: id,
        changes,
        ipAddress: req.ip,
        requestId: req.requestId,
      });
    }

    res.json({ claim: await loadClaim(id) });
  }),
);

claimsRouter.delete(
  "/:id",
  requirePermission("complaints.write"),
  validate({ params: idParam }),
  asyncHandler(async (req, res) => {
    const id = validatedParams<{ id: string }>(req).id;
    const [gone] = await db.delete(damageClaims).where(eq(damageClaims.id, id)).returning({ id: damageClaims.id, item: damageClaims.item });
    if (!gone) throw AppError.notFound("Damage case");

    await recordAudit({
      actor: { id: req.user!.id, email: req.user!.email },
      action: "claim.deleted",
      entityType: "damage_claim",
      entityId: id,
      changes: { item: gone.item },
      ipAddress: req.ip,
      requestId: req.requestId,
    });

    res.json({ ok: true });
  }),
);

const CLAIM_FILE_MAX_BYTES = 15 * 1024 * 1024;
const fileParams = z.object({ id: z.string().uuid(), fileId: z.string().uuid() });

const parseClaimFile = multer({
  storage: multer.memoryStorage(),
  defParamCharset: "utf8",
  limits: { fileSize: CLAIM_FILE_MAX_BYTES, files: 1, fields: 0, parts: 1 },
}).single("file");

const receiveClaimFile: RequestHandler = (req, res, next) => {
  parseClaimFile(req, res, (error: unknown) => {
    if (!error) return next();
    if (error instanceof multer.MulterError && error.code === "LIMIT_FILE_SIZE") {
      return next(new AppError("PAYLOAD_TOO_LARGE", 413, "FILE_TOO_LARGE"));
    }
    next(AppError.badRequest("The file could not be read."));
  });
};

async function claimLabel(id: string) {
  const [row] = await db.select({ caseNumber: damageClaims.caseNumber, item: damageClaims.item }).from(damageClaims).where(eq(damageClaims.id, id)).limit(1);
  if (!row) throw AppError.notFound("Damage case");
  return row.caseNumber ?? row.item;
}

claimsRouter.post(
  "/:id/files",
  requirePermission("complaints.write"),
  uploadRateLimit,
  validate({ params: idParam, query: z.object({ category: z.enum(DAMAGE_DOCUMENT_KEYS).default("other") }) }),
  receiveClaimFile,
  asyncHandler(async (req, res) => {
    const { id } = validatedParams<{ id: string }>(req);
    const { category } = validatedQuery<{ category: (typeof DAMAGE_DOCUMENT_KEYS)[number] }>(req);
    const file = req.file;
    if (!file || file.size === 0) throw AppError.badRequest("Choose a file.");
    const format = detectOfficeFile(file.buffer, file.originalname, PDF_EXCEL_AND_PHOTOS);
    if (!format) throw AppError.unprocessable("Only PDF, Excel and photo files (JPG, PNG, WebP) can be added.", { field: "file" });
    const label = await claimLabel(id);
    const name = officeFileName(file.originalname, format);
    const [uploader] = await db.select({ name: users.fullName }).from(users).where(eq(users.id, req.user!.id)).limit(1);

    await db.transaction(async (tx) => {
      await tx.insert(damageClaimFiles).values({ claimId: id, category, name, contentType: format.contentType, bytes: file.size, data: file.buffer, uploadedBy: req.user!.id, uploaderName: uploader?.name ?? req.user!.email });
      await tx.update(damageClaims).set({ updatedAt: new Date() }).where(eq(damageClaims.id, id));
      await recordAudit({ actor: { id: req.user!.id, email: req.user!.email }, action: "claim.file_added", entityType: "damage_claim", entityId: id, entityLabel: label, changes: { file: name, category }, ipAddress: req.ip, requestId: req.requestId }, tx);
    });

    res.status(201).json({ claim: await loadClaim(id) });
  }),
);

claimsRouter.get(
  "/:id/files/:fileId",
  requirePermission("complaints.read"),
  validate({ params: fileParams }),
  asyncHandler(async (req, res) => {
    const { id, fileId } = validatedParams<z.infer<typeof fileParams>>(req);
    const [file] = await db.select().from(damageClaimFiles).where(and(eq(damageClaimFiles.id, fileId), eq(damageClaimFiles.claimId, id))).limit(1);
    if (!file) throw AppError.notFound("File");
    res
      .set({
        "Content-Type": file.contentType,
        "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(file.name)}`,
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
      })
      .send(file.data);
  }),
);

claimsRouter.delete(
  "/:id/files/:fileId",
  requirePermission("complaints.write"),
  validate({ params: fileParams }),
  asyncHandler(async (req, res) => {
    const { id, fileId } = validatedParams<z.infer<typeof fileParams>>(req);
    const label = await claimLabel(id);
    await db.transaction(async (tx) => {
      const [removed] = await tx.delete(damageClaimFiles).where(and(eq(damageClaimFiles.id, fileId), eq(damageClaimFiles.claimId, id))).returning({ name: damageClaimFiles.name });
      if (!removed) throw AppError.notFound("File");
      await tx.update(damageClaims).set({ updatedAt: new Date() }).where(eq(damageClaims.id, id));
      await recordAudit({ actor: { id: req.user!.id, email: req.user!.email }, action: "claim.file_removed", entityType: "damage_claim", entityId: id, entityLabel: label, changes: { file: removed.name }, ipAddress: req.ip, requestId: req.requestId }, tx);
    });
    res.json({ claim: await loadClaim(id) });
  }),
);

claimsRouter.get(
  "/:id/report",
  requirePermission("complaints.read"),
  validate({ params: idParam, query: z.object({ approvalId: z.string().uuid().optional() }) }),
  asyncHandler(async (req, res) => {
    const { id } = validatedParams<{ id: string }>(req);
    const { approvalId } = validatedQuery<{ approvalId?: string }>(req);
    const document = await resolveExportDocument(req, { document: "claim", id });
    const needsApproval = await ownerApprovalRequired(req.user!.id);
    if (needsApproval && !approvalId) throw new AppError("APPROVAL_REQUIRED", 403, "Ask the owner to approve this PDF first.");

    const [row] = await db
      .select({
        claim: damageClaims,
        order: {
          reference: orders.reference,
          contactName: orders.contactName,
          contactEmail: orders.contactEmail,
          contactPhone: orders.contactPhone,
          company: orderCompany,
          originAddress: orders.originAddress,
          destinationAddress: orders.destinationAddress,
          scheduledDate: orders.scheduledDate,
        },
      })
      .from(damageClaims)
      .leftJoin(orders, eq(orders.id, damageClaims.orderId))
      .where(eq(damageClaims.id, id))
      .limit(1);
    if (!row) throw AppError.notFound("Damage case");

    const files = await db
      .select({ category: damageClaimFiles.category, name: damageClaimFiles.name, contentType: damageClaimFiles.contentType, createdAt: damageClaimFiles.createdAt, data: damageClaimFiles.data })
      .from(damageClaimFiles)
      .where(eq(damageClaimFiles.claimId, id))
      .orderBy(asc(damageClaimFiles.createdAt));

    const pdf = await renderDamageReportPdf({
      claim: row.claim,
      caseFile: row.claim.caseFile ?? {},
      order: row.order?.reference ? { ...row.order, company: row.order.company?.trim() || null } : null,
      company: await loadCompany(),
      files: files.map((file) => ({ ...file, data: file.contentType === "image/jpeg" || file.contentType === "image/png" ? file.data : null })),
    });

    await db.transaction(async (tx) => {
      if (needsApproval && approvalId) await consumeExportApproval(approvalId, req.user!.id, "export.document", document.payload, tx);
      await recordAudit({
        actor: { id: req.user!.id, email: req.user!.email },
        action: "document.exported",
        entityType: document.entityType,
        entityId: id,
        entityLabel: document.reference,
        changes: { page: document.page, format: "PDF", filters: { id }, ...(approvalId ? { approvalId } : {}) },
        ipAddress: req.ip,
        requestId: req.requestId,
      }, tx);
    });

    res
      .set({
        "Content-Type": "application/pdf",
        "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(`Schadenanzeige_${row.claim.caseNumber ?? id.slice(0, 8)}.pdf`)}`,
        "Cache-Control": "no-store",
      })
      .send(pdf);
  }),
);
