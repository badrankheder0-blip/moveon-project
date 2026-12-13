import { db, schema } from "@mon/db";
import { and, asc, desc, eq, gte, inArray, lte, ne, or, sql } from "drizzle-orm";
import { Router, type Request, type RequestHandler } from "express";
import multer from "multer";
import { jobChecklist, toLocale } from "@mon/core";
import { z } from "zod";

import { AppError } from "../../lib/errors.js";
import { anyFile } from "../../lib/office-files.js";
import { asyncHandler } from "../../middleware/error-handler.js";
import { uploadRateLimit } from "../../middleware/rate-limit.js";
import { requireAuth } from "../../middleware/require-auth.js";
import { hasPermission, requirePermission } from "../../middleware/require-permission.js";
import { validate, validatedParams, validatedQuery } from "../../middleware/validate.js";
import { recordAudit } from "../audit/audit.service.js";

const { orderFiles, orderJobReports, orderNotes, orders, salesQuotes, teams, users } = schema;

export const orderDayRouter: Router = Router();
orderDayRouter.use(requireAuth);

const isoDay = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Expected YYYY-MM-DD.");
const idParam = z.object({ id: z.string().uuid() });
const noteParams = z.object({ id: z.string().uuid(), noteId: z.string().uuid() });
const fileParams = z.object({ id: z.string().uuid(), fileId: z.string().uuid() });
const FILE_MAX_BYTES = 10 * 1024 * 1024;

const actorOf = (req: Request) => ({
  actor: { id: req.user!.id, email: req.user!.email },
  ipAddress: req.ip,
  requestId: req.requestId,
});

async function nameOf(userId: string) {
  const [row] = await db.select({ name: users.fullName, email: users.email }).from(users).where(eq(users.id, userId)).limit(1);
  return row?.name?.trim() || row?.email || "";
}

async function orderOrThrow(id: string) {
  const [order] = await db.select({ id: orders.id, reference: orders.reference }).from(orders).where(eq(orders.id, id)).limit(1);
  if (!order) throw AppError.notFound("Order");
  return order;
}

export async function recordsOf(orderIds: readonly string[]) {
  const out = new Map<string, { notes: NoteView[]; files: FileView[] }>();
  if (orderIds.length === 0) return out;
  const [notes, files] = await Promise.all([
    db
      .select({ id: orderNotes.id, orderId: orderNotes.orderId, day: orderNotes.day, body: orderNotes.body, authorId: orderNotes.authorId, authorName: orderNotes.authorName, createdAt: orderNotes.createdAt })
      .from(orderNotes)
      .where(inArray(orderNotes.orderId, [...orderIds]))
      .orderBy(desc(orderNotes.createdAt)),
    db
      .select({ id: orderFiles.id, orderId: orderFiles.orderId, day: orderFiles.day, name: orderFiles.name, contentType: orderFiles.contentType, bytes: orderFiles.bytes, uploaderName: orderFiles.uploaderName, createdAt: orderFiles.createdAt })
      .from(orderFiles)
      .where(inArray(orderFiles.orderId, [...orderIds]))
      .orderBy(desc(orderFiles.createdAt)),
  ]);
  for (const id of orderIds) out.set(id, { notes: [], files: [] });
  for (const { orderId, ...note } of notes) out.get(orderId)?.notes.push(note);
  for (const { orderId, ...file } of files) out.get(orderId)?.files.push(file);
  return out;
}

interface NoteView {
  id: string;
  day: string | null;
  body: string;
  authorId: string | null;
  authorName: string;
  createdAt: Date;
}

interface FileView {
  id: string;
  day: string | null;
  name: string;
  contentType: string;
  bytes: number;
  uploaderName: string;
  createdAt: Date;
}

export async function calendarVisits(from: string, to: string) {
  return db
    .select({
      id: salesQuotes.id,
      number: salesQuotes.number,
      status: salesQuotes.status,
      customerName: salesQuotes.customerName,
      company: salesQuotes.company,
      visitDate: salesQuotes.visitDate,
      visitTime: salesQuotes.visitTime,
      visitBy: salesQuotes.visitBy,
    })
    .from(salesQuotes)
    .where(and(ne(salesQuotes.status, "declined"), gte(salesQuotes.visitDate, from), lte(salesQuotes.visitDate, to)))
    .orderBy(asc(salesQuotes.visitDate), asc(salesQuotes.visitTime))
    .limit(1000);
}

orderDayRouter.get(
  "/day",
  requirePermission("orders.read"),
  validate({ query: z.object({ date: isoDay }) }),
  asyncHandler(async (req, res) => {
    const { date } = validatedQuery<{ date: string }>(req);
    const rows = await db
      .select({
        id: orders.id,
        reference: orders.reference,
        status: orders.status,
        serviceType: orders.serviceType,
        customerType: orders.customerType,
        contactName: orders.contactName,
        contactEmail: orders.contactEmail,
        contactPhone: orders.contactPhone,
        company: sql<string | null>`${orders.answers}->'company'->>'value'`,
        originAddress: orders.originAddress,
        destinationAddress: orders.destinationAddress,
        scheduledDate: orders.scheduledDate,
        scheduledTime: orders.scheduledTime,
        scheduledSecondDate: orders.scheduledSecondDate,
        crewSize: orders.crewSize,
        totalGross: orders.totalGross,
        customerNote: orders.notes,
        internalNotes: orders.internalNotes,
        teamName: teams.name,
      })
      .from(orders)
      .leftJoin(teams, eq(teams.id, orders.teamId))
      .where(and(ne(orders.status, "cancelled"), or(eq(orders.scheduledDate, date), eq(orders.scheduledSecondDate, date))))
      .orderBy(asc(orders.scheduledTime), asc(orders.reference))
      .limit(300);

    const records = await recordsOf(rows.map((row) => row.id));
    const visits = (await hasPermission(req.user!.id, "quotes.read"))
      ? await db
          .select({
            id: salesQuotes.id,
            number: salesQuotes.number,
            status: salesQuotes.status,
            customerName: salesQuotes.customerName,
            company: salesQuotes.company,
            customerEmail: salesQuotes.customerEmail,
            customerPhone: salesQuotes.customerPhone,
            address: salesQuotes.address,
            visitTime: salesQuotes.visitTime,
            visitBy: salesQuotes.visitBy,
            visitNote: salesQuotes.visitNote,
          })
          .from(salesQuotes)
          .where(and(ne(salesQuotes.status, "declined"), eq(salesQuotes.visitDate, date)))
          .orderBy(asc(salesQuotes.visitTime))
          .limit(200)
      : [];

    res.json({
      date,
      orders: rows.map((row) => ({
        ...row,
        company: row.company?.trim() || null,
        secondDay: row.scheduledDate !== date && row.scheduledSecondDate === date,
        ...(records.get(row.id) ?? { notes: [], files: [] }),
      })),
      visits,
    });
  }),
);

orderDayRouter.get(
  "/:id/records",
  requirePermission("orders.read"),
  validate({ params: idParam }),
  asyncHandler(async (req, res) => {
    const { id } = validatedParams<{ id: string }>(req);
    await orderOrThrow(id);
    res.json((await recordsOf([id])).get(id) ?? { notes: [], files: [] });
  }),
);

orderDayRouter.post(
  "/:id/notes",
  requirePermission("orders.write"),
  validate({ params: idParam, body: z.object({ body: z.string().trim().min(1).max(4000), day: isoDay.optional() }) }),
  asyncHandler(async (req, res) => {
    const { id } = validatedParams<{ id: string }>(req);
    const { body, day } = req.body as { body: string; day?: string };
    const order = await orderOrThrow(id);
    const authorName = await nameOf(req.user!.id);
    await db.transaction(async (tx) => {
      await tx.insert(orderNotes).values({ orderId: id, day: day ?? null, body, authorId: req.user!.id, authorName });
      await recordAudit({ ...actorOf(req), action: "order.note_added", entityType: "order", entityId: id, entityLabel: order.reference, changes: { day: day ?? null } }, tx);
    });
    res.status(201).json((await recordsOf([id])).get(id));
  }),
);

orderDayRouter.delete(
  "/:id/notes/:noteId",
  requirePermission("orders.write"),
  validate({ params: noteParams }),
  asyncHandler(async (req, res) => {
    const { id, noteId } = validatedParams<z.infer<typeof noteParams>>(req);
    const order = await orderOrThrow(id);
    await db.transaction(async (tx) => {
      const [removed] = await tx.delete(orderNotes).where(and(eq(orderNotes.id, noteId), eq(orderNotes.orderId, id))).returning({ id: orderNotes.id });
      if (!removed) throw AppError.notFound("Note");
      await recordAudit({ ...actorOf(req), action: "order.note_removed", entityType: "order", entityId: id, entityLabel: order.reference }, tx);
    });
    res.json((await recordsOf([id])).get(id));
  }),
);

const parseOrderFile = multer({
  storage: multer.memoryStorage(),
  defParamCharset: "utf8",
  limits: { fileSize: FILE_MAX_BYTES, files: 1, fields: 0, parts: 1 },
}).single("file");

const receiveOrderFile: RequestHandler = (req, res, next) => {
  parseOrderFile(req, res, (error: unknown) => {
    if (!error) return next();
    if (error instanceof multer.MulterError && error.code === "LIMIT_FILE_SIZE") {
      return next(new AppError("PAYLOAD_TOO_LARGE", 413, "FILE_TOO_LARGE"));
    }
    next(AppError.badRequest("The file could not be read."));
  });
};

orderDayRouter.post(
  "/:id/files",
  requirePermission("orders.write"),
  uploadRateLimit,
  validate({ params: idParam, query: z.object({ day: isoDay.optional() }) }),
  receiveOrderFile,
  asyncHandler(async (req, res) => {
    const { id } = validatedParams<{ id: string }>(req);
    const { day } = validatedQuery<{ day?: string }>(req);
    const file = req.file;
    if (!file || file.size === 0) throw AppError.badRequest("Choose a file.");
    const order = await orderOrThrow(id);
    const { name, contentType } = anyFile(file.buffer, file.originalname);
    const uploaderName = await nameOf(req.user!.id);
    await db.transaction(async (tx) => {
      await tx.insert(orderFiles).values({ orderId: id, day: day ?? null, name, contentType, bytes: file.size, data: file.buffer, uploadedBy: req.user!.id, uploaderName });
      await recordAudit({ ...actorOf(req), action: "order.file_added", entityType: "order", entityId: id, entityLabel: order.reference, changes: { file: name, day: day ?? null } }, tx);
    });
    res.status(201).json((await recordsOf([id])).get(id));
  }),
);

orderDayRouter.get(
  "/:id/files/:fileId",
  requirePermission("orders.read"),
  validate({ params: fileParams }),
  asyncHandler(async (req, res) => {
    const { id, fileId } = validatedParams<z.infer<typeof fileParams>>(req);
    const [file] = await db.select().from(orderFiles).where(and(eq(orderFiles.id, fileId), eq(orderFiles.orderId, id))).limit(1);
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

orderDayRouter.delete(
  "/:id/files/:fileId",
  requirePermission("orders.write"),
  validate({ params: fileParams }),
  asyncHandler(async (req, res) => {
    const { id, fileId } = validatedParams<z.infer<typeof fileParams>>(req);
    const order = await orderOrThrow(id);
    await db.transaction(async (tx) => {
      const [removed] = await tx.delete(orderFiles).where(and(eq(orderFiles.id, fileId), eq(orderFiles.orderId, id))).returning({ name: orderFiles.name });
      if (!removed) throw AppError.notFound("File");
      await recordAudit({ ...actorOf(req), action: "order.file_removed", entityType: "order", entityId: id, entityLabel: order.reference, changes: { file: removed.name } }, tx);
    });
    res.json((await recordsOf([id])).get(id));
  }),
);

/**
 * The job day as the team recorded it on the crew page: the checklist, and
 * whether (and by whom) the customer signed on handover.
 */
orderDayRouter.get(
  "/:id/job-day",
  requirePermission("orders.read"),
  validate({ params: idParam }),
  asyncHandler(async (req, res) => {
    const { id } = validatedParams<{ id: string }>(req);
    const [order] = await db.select({ serviceType: orders.serviceType }).from(orders).where(eq(orders.id, id)).limit(1);
    if (!order) throw AppError.notFound("Order");
    const [report] = await db
      .select({ checklist: orderJobReports.checklist, signedName: orderJobReports.signedName, signedAt: orderJobReports.signedAt, signedBy: orderJobReports.signedBy })
      .from(orderJobReports)
      .where(eq(orderJobReports.orderId, id))
      .limit(1);
    const done = report?.checklist ?? {};
    const locale = toLocale((req.get("accept-language") ?? "de").slice(0, 2));
    res.set("Cache-Control", "private, no-store").json({
      checklist: jobChecklist(order.serviceType, locale).map((step) => ({ ...step, done: Boolean(done[step.key]), at: done[step.key]?.at ?? null, by: done[step.key]?.by ?? null })),
      signature: report?.signedAt ? { name: report.signedName, at: report.signedAt, by: report.signedBy } : null,
    });
  }),
);

/**
 * Withdrawals received for this order through the website's withdrawal
 * function, newest first, so whoever opens the order sees one before acting
 * on it. They live in the website inbox; this reads them by the order they
 * were matched to.
 */
orderDayRouter.get(
  "/:id/withdrawals",
  requirePermission("orders.read"),
  validate({ params: idParam }),
  asyncHandler(async (req, res) => {
    const { id } = validatedParams<{ id: string }>(req);
    const rows = await db
      .select({ id: schema.leads.id, name: schema.leads.name, email: schema.leads.email, status: schema.leads.status, data: schema.leads.data, createdAt: schema.leads.createdAt })
      .from(schema.leads)
      .where(and(eq(schema.leads.kind, "withdrawal"), sql`${schema.leads.data}->>'orderId' = ${id}`))
      .orderBy(desc(schema.leads.createdAt));
    res.set("Cache-Control", "private, no-store").json({
      withdrawals: rows.map((row) => ({ id: row.id, name: row.name, email: row.email, status: row.status, contract: row.data.contract ?? "", receivedAt: row.data.receivedAt ?? row.createdAt })),
    });
  }),
);

orderDayRouter.get(
  "/:id/signature",
  requirePermission("orders.read"),
  validate({ params: idParam }),
  asyncHandler(async (req, res) => {
    const { id } = validatedParams<{ id: string }>(req);
    const [report] = await db.select({ signature: orderJobReports.signature }).from(orderJobReports).where(eq(orderJobReports.orderId, id)).limit(1);
    if (!report?.signature) throw AppError.notFound("Signature");
    res.set({ "Content-Type": "image/png", "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" }).send(report.signature);
  }),
);
