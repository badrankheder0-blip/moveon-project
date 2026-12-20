import { insurance } from "@mon/core";
import { db, schema } from "@mon/db";
import type { InsuranceAnswers } from "@mon/db/schema";
import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";
import { Router, type RequestHandler } from "express";
import multer from "multer";
import { z } from "zod";

import { AppError } from "../../lib/errors.js";
import { brandedWorkbook, type KitColumn } from "../../lib/excel-kit.js";
import { detectOfficeFile, officeFileName } from "../../lib/office-files.js";
import { asyncHandler } from "../../middleware/error-handler.js";
import { uploadRateLimit } from "../../middleware/rate-limit.js";
import { requireAuth } from "../../middleware/require-auth.js";
import { requirePermission } from "../../middleware/require-permission.js";
import { validate, validatedParams, validatedQuery } from "../../middleware/validate.js";
import { recordAudit } from "../audit/audit.service.js";
import { businessToday } from "../invoices/invoices.service.js";
import { companyDetails } from "../sales-quotes/sales-quotes.service.js";

const { documentCounters, insuranceApplicationFiles, insuranceApplications, users } = schema;

type ListKey = insurance.InsuranceListKey;
type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

const LIST_TABLES = {
  branches: schema.insuranceApplicationBranches,
  warehouses: schema.insuranceApplicationWarehouses,
  vehicles: schema.insuranceApplicationVehicles,
  locations: schema.insuranceApplicationLocations,
  prior_insurance: schema.insuranceApplicationPriorInsurance,
  claims: schema.insuranceApplicationClaims,
} as const satisfies Record<ListKey, unknown>;

export const insuranceRouter: Router = Router();

insuranceRouter.use(requireAuth);

const partValue = z.union([z.string().max(5000), z.array(z.string().max(200)).max(100), z.boolean()]);
const fieldValue = z.union([partValue, z.record(z.string().max(60), partValue), z.null()]);
const answersSchema = z.record(z.string().max(80), fieldValue);
const rowSchema = z.object({ id: z.string().uuid(), data: answersSchema });
const listsSchema = z.object(
  Object.fromEntries(insurance.INSURANCE_LISTS.map((key) => [key, z.array(rowSchema).max(insurance.INSURANCE_LIST_DEFS[key].max).default([])])) as Record<ListKey, z.ZodDefault<z.ZodArray<typeof rowSchema>>>,
);
const saveBody = z.object({ answers: answersSchema.default({}), lists: listsSchema.prefault({}) });
const idParam = z.object({ id: z.string().uuid() });
const fileParams = z.object({ id: z.string().uuid(), fileId: z.string().uuid() });

type SaveBody = z.infer<typeof saveBody>;

interface FileRef {
  id: string;
  field: string;
  row: string | null;
  name: string;
  contentType: string;
  bytes: number;
  uploaderName: string;
  createdAt: string;
}

function companyOf(answers: InsuranceAnswers): string {
  const name = answers.company_legal_name;
  return typeof name === "string" ? name.trim().slice(0, 200) : "";
}

async function nextNumber(tx: Tx): Promise<string> {
  const year = Number(businessToday().slice(0, 4));
  const [counter] = await tx
    .insert(documentCounters)
    .values({ kind: "insurance_application", year, last: 1 })
    .onConflictDoUpdate({ target: [documentCounters.kind, documentCounters.year], set: { last: sql`${documentCounters.last} + 1` } })
    .returning({ last: documentCounters.last });
  return `VA-${year}-${String(counter!.last).padStart(4, "0")}`;
}

async function listsOf(ids: string[]): Promise<Map<string, insurance.Lists>> {
  const out = new Map<string, Record<ListKey, insurance.ListRow[]>>();
  for (const id of ids) out.set(id, { branches: [], warehouses: [], vehicles: [], locations: [], prior_insurance: [], claims: [] });
  if (!ids.length) return out;
  for (const key of insurance.INSURANCE_LISTS) {
    const table = LIST_TABLES[key];
    const rows = await db.select().from(table).where(inArray(table.applicationId, ids)).orderBy(asc(table.sortOrder), asc(table.createdAt));
    for (const row of rows) out.get(row.applicationId)?.[key].push({ id: row.id, data: row.data });
  }
  return out;
}

async function filesOf(ids: string[]): Promise<Map<string, FileRef[]>> {
  const out = new Map<string, FileRef[]>(ids.map((id) => [id, []]));
  if (!ids.length) return out;
  const rows = await db
    .select({
      id: insuranceApplicationFiles.id,
      applicationId: insuranceApplicationFiles.applicationId,
      field: insuranceApplicationFiles.field,
      row: insuranceApplicationFiles.rowId,
      name: insuranceApplicationFiles.name,
      contentType: insuranceApplicationFiles.contentType,
      bytes: insuranceApplicationFiles.bytes,
      uploaderName: insuranceApplicationFiles.uploaderName,
      createdAt: insuranceApplicationFiles.createdAt,
    })
    .from(insuranceApplicationFiles)
    .where(inArray(insuranceApplicationFiles.applicationId, ids))
    .orderBy(asc(insuranceApplicationFiles.createdAt));
  for (const row of rows) out.get(row.applicationId)?.push({ id: row.id, field: row.field, row: row.row, name: row.name, contentType: row.contentType, bytes: row.bytes, uploaderName: row.uploaderName, createdAt: row.createdAt.toISOString() });
  return out;
}

type ApplicationRow = typeof insuranceApplications.$inferSelect;

function progressOf(answers: InsuranceAnswers, lists: insurance.Lists, files: FileRef[]) {
  const result = insurance.assess({ answers, lists, files: files.map((file) => ({ field: file.field, row: file.row })) });
  return { required: result.required, missing: result.missing, issues: result.issues.length };
}

function present(row: ApplicationRow, lists: insurance.Lists, files: FileRef[], creatorName: string | null) {
  return {
    id: row.id,
    number: row.number,
    status: row.status,
    companyName: row.companyName,
    products: row.products,
    answers: row.answers,
    lists,
    files,
    progress: progressOf(row.answers, lists, files),
    createdByName: creatorName,
    submittedAt: row.submittedAt?.toISOString() ?? null,
    decidedAt: row.decidedAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

async function loadApplication(id: string) {
  const [row] = await db
    .select({ application: insuranceApplications, creator: users.fullName })
    .from(insuranceApplications)
    .leftJoin(users, eq(users.id, insuranceApplications.createdBy))
    .where(eq(insuranceApplications.id, id))
    .limit(1);
  if (!row) throw AppError.notFound("Insurance application");
  const lists = (await listsOf([id])).get(id)!;
  const files = (await filesOf([id])).get(id) ?? [];
  return present(row.application, lists, files, row.creator);
}

async function requireDraft(id: string, tx: Tx | typeof db = db): Promise<ApplicationRow> {
  const [row] = await tx.select().from(insuranceApplications).where(eq(insuranceApplications.id, id)).limit(1);
  if (!row) throw AppError.notFound("Insurance application");
  if (row.status !== "draft") throw AppError.conflict("INVALID_STATE_TRANSITION", "Only a draft can be changed. Reopen it first.");
  return row;
}

function cleanLists(raw: SaveBody["lists"]): Record<ListKey, insurance.ListRow[]> {
  const out = {} as Record<ListKey, insurance.ListRow[]>;
  for (const key of insurance.INSURANCE_LISTS) {
    const seen = new Set<string>();
    out[key] = (raw[key] ?? [])
      .filter((row) => !seen.has(row.id) && seen.add(row.id))
      .map((row) => ({ id: row.id, data: insurance.cleanRowData(key, row.data) }));
  }
  return out;
}

async function writeLists(tx: Tx, applicationId: string, lists: Record<ListKey, insurance.ListRow[]>) {
  const keptRows: string[] = [];
  for (const key of insurance.INSURANCE_LISTS) {
    const table = LIST_TABLES[key];
    const rows = lists[key];
    const ids = rows.map((row) => row.id);
    keptRows.push(...ids);
    const existing = await tx.select({ id: table.id, applicationId: table.applicationId }).from(table).where(inArray(table.id, ids.length ? ids : ["00000000-0000-0000-0000-000000000000"]));
    if (existing.some((row) => row.applicationId !== applicationId)) throw AppError.badRequest("A row belongs to another application.");
    await tx.delete(table).where(ids.length ? and(eq(table.applicationId, applicationId), sql`${table.id} not in (${sql.join(ids.map((id) => sql`${id}::uuid`), sql`, `)})`) : eq(table.applicationId, applicationId));
    const now = new Date();
    for (const [index, row] of rows.entries()) {
      await tx
        .insert(table)
        .values({ id: row.id, applicationId, sortOrder: index, data: row.data, updatedAt: now })
        .onConflictDoUpdate({ target: table.id, set: { sortOrder: index, data: row.data, updatedAt: now } });
    }
  }
  await tx
    .delete(insuranceApplicationFiles)
    .where(
      and(
        eq(insuranceApplicationFiles.applicationId, applicationId),
        sql`${insuranceApplicationFiles.rowId} is not null`,
        keptRows.length ? sql`${insuranceApplicationFiles.rowId} not in (${sql.join(keptRows.map((id) => sql`${id}::uuid`), sql`, `)})` : sql`true`,
      ),
    );
}

const actor = (req: Parameters<RequestHandler>[0]) => ({ id: req.user!.id, email: req.user!.email });

insuranceRouter.get(
  "/",
  requirePermission("complaints.read"),
  asyncHandler(async (_req, res) => {
    const rows = await db
      .select({ application: insuranceApplications, creator: users.fullName })
      .from(insuranceApplications)
      .leftJoin(users, eq(users.id, insuranceApplications.createdBy))
      .orderBy(desc(insuranceApplications.updatedAt))
      .limit(500);
    const ids = rows.map((row) => row.application.id);
    const [lists, files] = await Promise.all([listsOf(ids), filesOf(ids)]);
    res.json({
      applications: rows.map(({ application, creator }) => {
        const full = present(application, lists.get(application.id)!, files.get(application.id) ?? [], creator);
        const start = application.answers.start_date;
        return {
          id: full.id,
          number: full.number,
          status: full.status,
          companyName: full.companyName,
          products: full.products,
          progress: full.progress,
          startDate: typeof start === "string" ? start : null,
          createdByName: full.createdByName,
          submittedAt: full.submittedAt,
          createdAt: full.createdAt,
          updatedAt: full.updatedAt,
        };
      }),
    });
  }),
);

insuranceRouter.post(
  "/",
  requirePermission("complaints.write"),
  validate({ body: saveBody }),
  asyncHandler(async (req, res) => {
    const body = req.body as SaveBody;
    const answers = insurance.cleanAnswers(body.answers);
    const lists = cleanLists(body.lists);
    const id = await db.transaction(async (tx) => {
      const number = await nextNumber(tx);
      const [row] = await tx
        .insert(insuranceApplications)
        .values({ number, answers, companyName: companyOf(answers), products: insurance.selectedProducts(answers), createdBy: req.user!.id, updatedBy: req.user!.id })
        .returning({ id: insuranceApplications.id });
      await writeLists(tx, row!.id, lists);
      await recordAudit({ actor: actor(req), action: "insurance_application.created", entityType: "insurance_application", entityId: row!.id, entityLabel: `${number} ${companyOf(answers)}`, ipAddress: req.ip, requestId: req.requestId }, tx);
      return row!.id;
    });
    res.status(201).json({ application: await loadApplication(id) });
  }),
);

insuranceRouter.get(
  "/:id",
  requirePermission("complaints.read"),
  validate({ params: idParam }),
  asyncHandler(async (req, res) => {
    const { id } = validatedParams<{ id: string }>(req);
    res.json({ application: await loadApplication(id) });
  }),
);

insuranceRouter.patch(
  "/:id",
  requirePermission("complaints.write"),
  validate({ params: idParam, body: saveBody }),
  asyncHandler(async (req, res) => {
    const { id } = validatedParams<{ id: string }>(req);
    const body = req.body as SaveBody;
    const answers = insurance.cleanAnswers(body.answers);
    const lists = cleanLists(body.lists);
    await db.transaction(async (tx) => {
      await requireDraft(id, tx);
      await tx
        .update(insuranceApplications)
        .set({ answers, companyName: companyOf(answers), products: insurance.selectedProducts(answers), updatedBy: req.user!.id, updatedAt: new Date() })
        .where(eq(insuranceApplications.id, id));
      await writeLists(tx, id, lists);
    });
    res.json({ application: await loadApplication(id) });
  }),
);

insuranceRouter.post(
  "/:id/submit",
  requirePermission("complaints.write"),
  validate({ params: idParam }),
  asyncHandler(async (req, res) => {
    const { id } = validatedParams<{ id: string }>(req);
    const current = await loadApplication(id);
    if (current.status !== "draft") throw AppError.conflict("INVALID_STATE_TRANSITION", "This application was already submitted.");
    const result = insurance.assess({ answers: current.answers, lists: current.lists, files: current.files.map((file) => ({ field: file.field, row: file.row })) });
    if (result.issues.length) throw AppError.unprocessable("The application is not complete.", { issues: result.issues });
    await db.transaction(async (tx) => {
      await tx.update(insuranceApplications).set({ status: "submitted", submittedAt: new Date(), updatedBy: req.user!.id, updatedAt: new Date() }).where(eq(insuranceApplications.id, id));
      await recordAudit({ actor: actor(req), action: "insurance_application.submitted", entityType: "insurance_application", entityId: id, entityLabel: `${current.number} ${current.companyName}`, ipAddress: req.ip, requestId: req.requestId }, tx);
    });
    res.json({ application: await loadApplication(id) });
  }),
);

const STATUS_MOVES: Record<insurance.InsuranceApplicationStatus, readonly insurance.InsuranceApplicationStatus[]> = {
  draft: [],
  submitted: ["draft", "accepted", "declined"],
  accepted: ["submitted"],
  declined: ["submitted", "draft"],
};

insuranceRouter.post(
  "/:id/status",
  requirePermission("complaints.write"),
  validate({ params: idParam, body: z.object({ status: z.enum(insurance.INSURANCE_APPLICATION_STATUSES) }) }),
  asyncHandler(async (req, res) => {
    const { id } = validatedParams<{ id: string }>(req);
    const { status } = req.body as { status: insurance.InsuranceApplicationStatus };
    const [row] = await db.select().from(insuranceApplications).where(eq(insuranceApplications.id, id)).limit(1);
    if (!row) throw AppError.notFound("Insurance application");
    if (!STATUS_MOVES[row.status].includes(status)) throw AppError.conflict("INVALID_STATE_TRANSITION", `An application cannot go from ${row.status} to ${status}.`);
    const now = new Date();
    await db.transaction(async (tx) => {
      await tx
        .update(insuranceApplications)
        .set({
          status,
          updatedBy: req.user!.id,
          updatedAt: now,
          decidedAt: status === "accepted" || status === "declined" ? now : null,
          ...(status === "draft" ? { submittedAt: null } : {}),
        })
        .where(eq(insuranceApplications.id, id));
      await recordAudit({ actor: actor(req), action: "insurance_application.status", entityType: "insurance_application", entityId: id, entityLabel: `${row.number} ${row.companyName}`, changes: { from: row.status, to: status }, ipAddress: req.ip, requestId: req.requestId }, tx);
    });
    res.json({ application: await loadApplication(id) });
  }),
);

insuranceRouter.delete(
  "/:id",
  requirePermission("complaints.write"),
  validate({ params: idParam }),
  asyncHandler(async (req, res) => {
    const { id } = validatedParams<{ id: string }>(req);
    await db.transaction(async (tx) => {
      const [removed] = await tx.delete(insuranceApplications).where(eq(insuranceApplications.id, id)).returning({ number: insuranceApplications.number, companyName: insuranceApplications.companyName });
      if (!removed) throw AppError.notFound("Insurance application");
      await recordAudit({ actor: actor(req), action: "insurance_application.deleted", entityType: "insurance_application", entityId: id, entityLabel: `${removed.number} ${removed.companyName}`, ipAddress: req.ip, requestId: req.requestId }, tx);
    });
    res.status(204).end();
  }),
);

const FILE_MAX_BYTES = 15 * 1024 * 1024;

const parseFile = multer({
  storage: multer.memoryStorage(),
  defParamCharset: "utf8",
  limits: { fileSize: FILE_MAX_BYTES, files: 1, fields: 0, parts: 1 },
}).single("file");

const receiveFile: RequestHandler = (req, res, next) => {
  parseFile(req, res, (error: unknown) => {
    if (!error) return next();
    if (error instanceof multer.MulterError && error.code === "LIMIT_FILE_SIZE") return next(new AppError("PAYLOAD_TOO_LARGE", 413, "FILE_TOO_LARGE"));
    next(AppError.badRequest("The file could not be read."));
  });
};

const fileQuery = z.object({
  field: z.string().min(1).max(80),
  list: z.enum(insurance.INSURANCE_LISTS).optional(),
  row: z.string().uuid().optional(),
});

insuranceRouter.post(
  "/:id/files",
  requirePermission("complaints.write"),
  uploadRateLimit,
  validate({ params: idParam, query: fileQuery }),
  receiveFile,
  asyncHandler(async (req, res) => {
    const { id } = validatedParams<{ id: string }>(req);
    const { field, list, row } = validatedQuery<z.infer<typeof fileQuery>>(req);
    if (Boolean(list) !== Boolean(row) || !insurance.knownFileField(field, list ?? null)) throw AppError.badRequest("This field does not take files.");
    const file = req.file;
    if (!file || file.size === 0) throw AppError.badRequest("Choose a file.");
    const format = detectOfficeFile(file.buffer, file.originalname, ["pdf", "jpg", "png"]);
    if (!format) throw AppError.unprocessable("Only PDF, JPG and PNG files can be added.", { field: "file" });
    const application = await requireDraft(id);
    if (list && row) {
      const table = LIST_TABLES[list];
      const [owner] = await db.select({ id: table.id }).from(table).where(and(eq(table.id, row), eq(table.applicationId, id))).limit(1);
      if (!owner) throw AppError.unprocessable("Save the row before adding files to it.");
    }
    const name = officeFileName(file.originalname, format);
    const [uploader] = await db.select({ name: users.fullName }).from(users).where(eq(users.id, req.user!.id)).limit(1);
    const [created] = await db.transaction(async (tx) => {
      const inserted = await tx
        .insert(insuranceApplicationFiles)
        .values({ applicationId: id, field, rowId: row ?? null, name, contentType: format.contentType, bytes: file.size, data: file.buffer, uploadedBy: req.user!.id, uploaderName: uploader?.name ?? req.user!.email })
        .returning({ id: insuranceApplicationFiles.id, createdAt: insuranceApplicationFiles.createdAt });
      await tx.update(insuranceApplications).set({ updatedAt: new Date() }).where(eq(insuranceApplications.id, id));
      await recordAudit({ actor: actor(req), action: "insurance_application.file_added", entityType: "insurance_application", entityId: id, entityLabel: `${application.number} ${application.companyName}`, changes: { file: name, field }, ipAddress: req.ip, requestId: req.requestId }, tx);
      return inserted;
    });
    const ref: FileRef = { id: created!.id, field, row: row ?? null, name, contentType: format.contentType, bytes: file.size, uploaderName: uploader?.name ?? req.user!.email, createdAt: created!.createdAt.toISOString() };
    res.status(201).json({ file: ref });
  }),
);

insuranceRouter.get(
  "/:id/files/:fileId",
  requirePermission("complaints.read"),
  validate({ params: fileParams }),
  asyncHandler(async (req, res) => {
    const { id, fileId } = validatedParams<z.infer<typeof fileParams>>(req);
    const [file] = await db.select().from(insuranceApplicationFiles).where(and(eq(insuranceApplicationFiles.id, fileId), eq(insuranceApplicationFiles.applicationId, id))).limit(1);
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

insuranceRouter.delete(
  "/:id/files/:fileId",
  requirePermission("complaints.write"),
  validate({ params: fileParams }),
  asyncHandler(async (req, res) => {
    const { id, fileId } = validatedParams<z.infer<typeof fileParams>>(req);
    const application = await requireDraft(id);
    await db.transaction(async (tx) => {
      const [removed] = await tx.delete(insuranceApplicationFiles).where(and(eq(insuranceApplicationFiles.id, fileId), eq(insuranceApplicationFiles.applicationId, id))).returning({ name: insuranceApplicationFiles.name, field: insuranceApplicationFiles.field });
      if (!removed) throw AppError.notFound("File");
      await tx.update(insuranceApplications).set({ updatedAt: new Date() }).where(eq(insuranceApplications.id, id));
      await recordAudit({ actor: actor(req), action: "insurance_application.file_removed", entityType: "insurance_application", entityId: id, entityLabel: `${application.number} ${application.companyName}`, changes: { file: removed.name, field: removed.field }, ipAddress: req.ip, requestId: req.requestId }, tx);
    });
    res.status(204).end();
  }),
);

function optionLabel(options: readonly insurance.InsuranceOption[] | undefined, key: string): string {
  return options?.find((option) => option.key === key)?.label.de ?? key;
}

insuranceRouter.get(
  "/:id/vehicle-list",
  requirePermission("complaints.read"),
  validate({ params: idParam }),
  asyncHandler(async (req, res) => {
    const { id } = validatedParams<{ id: string }>(req);
    const application = await loadApplication(id);
    const fields = insurance.INSURANCE_LIST_DEFS.vehicles.fields;
    const def = (key: string) => fields.find((field) => field.key === key);
    const columns: KitColumn[] = [
      { key: "plate", label: "Kennzeichen", width: 16 },
      { key: "vin", label: "FIN", width: 22 },
      { key: "first", label: "Erstzulassung", width: 15 },
      { key: "type", label: "Fahrzeugart", width: 18 },
      { key: "gvw", label: "zGG", width: 11 },
      { key: "scope", label: "Geltungsbereich", width: 26 },
      { key: "coverage", label: "Deckung gewünscht", width: 20 },
      { key: "tk", label: "SB TK", width: 10 },
      { key: "vk", label: "SB VK", width: 10 },
      { key: "sf", label: "SF-Klasse", width: 11 },
      { key: "leased", label: "Leasing", width: 10 },
    ];
    const rows = application.lists.vehicles.map((row) => {
      const data = row.data;
      const coverage = insurance.listOf(insurance.partOf(data.coverage, "desired"));
      return {
        plate: insurance.textOf(data.plate),
        vin: insurance.textOf(insurance.partOf(data.vin_first_reg, "vin")),
        first: insurance.formatDateDE(insurance.textOf(insurance.partOf(data.vin_first_reg, "first_registration"))),
        type: optionLabel(def("type")?.options, insurance.textOf(data.type)),
        gvw: optionLabel(def("gvw_class")?.options, insurance.textOf(data.gvw_class)),
        scope: optionLabel(def("scope")?.options, insurance.textOf(data.scope)),
        coverage: coverage.map((item) => item.toUpperCase()).join(", "),
        tk: insurance.textOf(insurance.partOf(data.deductible, "partial")),
        vk: insurance.textOf(insurance.partOf(data.deductible, "comprehensive")),
        sf: optionLabel(def("sf_class")?.options, insurance.textOf(data.sf_class)),
        leased: insurance.answerOf(data.leased) === "yes" ? "ja" : insurance.answerOf(data.leased) === "no" ? "nein" : "",
      };
    });
    const kit = await brandedWorkbook({ lang: "de", company: await companyDetails() });
    const sheet = kit.sheet("Fahrzeugliste", {
      title: `Fahrzeugliste · ${application.number}`,
      subtitle: `${rows.length} ${rows.length === 1 ? "Fahrzeug" : "Fahrzeuge"}`,
      columns: columns.length,
    });
    kit.table(sheet, 6, columns, rows, { name: `Fahrzeuge ${application.number}` });
    const buffer = await kit.finish();
    res
      .set({
        "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(`Fahrzeugliste_${application.number}.xlsx`)}`,
        "Cache-Control": "no-store",
      })
      .send(buffer);
  }),
);
