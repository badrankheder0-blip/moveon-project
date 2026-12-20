import { randomUUID } from "node:crypto";

import { env } from "@mon/config";
import {
  APPLICATION_STATUSES,
  berlinToday,
  CONTRACT_KINDS,
  EMPLOYMENT_TYPES,
  JOB_BENEFITS,
  JOB_LANGUAGE_CODES,
  JOB_LICENCES,
  jobState,
  LANGUAGE_LEVELS,
  SALARY_UNITS,
} from "@mon/core";
import { db, schema, type Executor } from "@mon/db";
import { and, asc, count, desc, eq, gte, inArray, isNotNull, isNull, lte, max, ne, or, sql } from "drizzle-orm";
import { Router, type RequestHandler } from "express";
import multer from "multer";
import { z } from "zod";

import { AppError } from "../../lib/errors.js";
import { logger } from "../../lib/logger.js";
import { mailer } from "../../lib/mailer.js";
import { asyncHandler } from "../../middleware/error-handler.js";
import { jobApplicationRateLimit } from "../../middleware/rate-limit.js";
import { requireAuth } from "../../middleware/require-auth.js";
import { requirePermission } from "../../middleware/require-permission.js";
import { validate, validatedParams, validatedQuery } from "../../middleware/validate.js";
import { diffFields, recordAudit } from "../audit/audit.service.js";

import {
  cleanFileName,
  deleteJobFile,
  detectJobFile,
  JOB_ATTACHMENTS_MAX,
  JOB_FILE_MAX_BYTES,
  readJobFile,
  storeJobFile,
} from "./job-files.js";
import { cleanRichText } from "./rich-text.js";
import { calendarDay } from "../../lib/schemas.js";

/**
 * Job postings and applications.
 *
 * Public: the list of active postings, one posting's details, and sending an
 * application with a CV and attachments for it. Dashboard ("content.write"):
 * creating, editing, switching off and deleting postings, and reading the
 * applications sent for each, files included.
 *
 * Every public read goes to the database uncached, so a change in the
 * dashboard is on the website the moment it is saved.
 */

const { jobs, jobApplications } = schema;
type JobApplicationFile = schema.JobApplicationFile;

export const jobsRouter: Router = Router();

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const live = () => {
  const today = berlinToday();
  return and(
    isNull(jobs.deletedAt),
    or(eq(jobs.isActive, true), and(isNotNull(jobs.pausedUntil), lte(jobs.pausedUntil, today))),
    or(isNull(jobs.applyBy), gte(jobs.applyBy, today)),
  );
};

/** "Fahrer, Führerschein C1/CE (m/w/d)" → "fahrer-fuehrerschein-c1-ce-m-w-d". */
function slugify(title: string): string {
  return (
    title
      .toLowerCase()
      .replace(/ä/g, "ae")
      .replace(/ö/g, "oe")
      .replace(/ü/g, "ue")
      .replace(/ß/g, "ss")
      .normalize("NFKD")
      .replace(/[̀-ͯ]/g, "")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 80) || "stelle"
  );
}

/** A slug no other posting uses: the title's, then -2, -3… */
async function freeSlug(title: string, exceptId?: string, executor: Executor = db): Promise<string> {
  const base = slugify(title);
  for (let n = 1; n < 100; n += 1) {
    const candidate = n === 1 ? base : `${base}-${n}`;
    const [taken] = await executor
      .select({ id: jobs.id })
      .from(jobs)
      .where(exceptId ? and(eq(jobs.slug, candidate), ne(jobs.id, exceptId)) : eq(jobs.slug, candidate))
      .limit(1);
    if (!taken) return candidate;
  }
  return `${base}-${Date.now()}`;
}

// ── Website ──────────────────────────────────────────────────────────────

const listColumns = {
  id: jobs.id,
  slug: jobs.slug,
  title: jobs.title,
  summary: jobs.summary,
  location: jobs.location,
  employmentType: jobs.employmentType,
  category: jobs.category,
  startNow: jobs.startNow,
  startDate: jobs.startDate,
  weeklyHours: jobs.weeklyHours,
  salaryMin: jobs.salaryMin,
  salaryMax: jobs.salaryMax,
  salaryUnit: jobs.salaryUnit,
  applyBy: jobs.applyBy,
};

jobsRouter.get(
  "/",
  asyncHandler(async (_req, res) => {
    const items = await db.select(listColumns).from(jobs).where(live()).orderBy(asc(jobs.sortOrder), asc(jobs.createdAt));
    res.set("Cache-Control", "no-store").json({ items });
  }),
);

const slugParam = z.object({ slug: z.string().regex(/^[a-z0-9-]{1,100}$/) });

jobsRouter.get(
  "/posting/:slug",
  validate({ params: slugParam }),
  asyncHandler(async (req, res) => {
    const { slug } = validatedParams<{ slug: string }>(req);
    const [job] = await db
      .select({
        ...listColumns,
        description: jobs.description,
        tasks: jobs.tasks,
        requirements: jobs.requirements,
        offer: jobs.offer,
        workingTimes: jobs.workingTimes,
        contractKind: jobs.contractKind,
        contractMonths: jobs.contractMonths,
        openings: jobs.openings,
        experienceYears: jobs.experienceYears,
        licences: jobs.licences,
        languages: jobs.languages,
        benefits: jobs.benefits,
        cvRequired: jobs.cvRequired,
        contactName: jobs.contactName,
        contactPhone: jobs.contactPhone,
        contactEmail: jobs.contactEmail,
      })
      .from(jobs)
      .where(and(eq(jobs.slug, slug), live()))
      .limit(1);
    if (!job) throw AppError.notFound("Job");
    res.set("Cache-Control", "no-store").json({ job });
  }),
);

/** The CV and up to five attachments, in memory, each under the size cap. */
const parseApplication = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: JOB_FILE_MAX_BYTES, files: 1 + JOB_ATTACHMENTS_MAX, fields: 20, fieldSize: 20_000 },
}).fields([
  { name: "cv", maxCount: 1 },
  { name: "attachments", maxCount: JOB_ATTACHMENTS_MAX },
]);

const receiveApplication: RequestHandler = (req, res, next) => {
  parseApplication(req, res, (error: unknown) => {
    if (!error) return next();
    if (error instanceof multer.MulterError) {
      return next(
        error.code === "LIMIT_FILE_SIZE"
          ? new AppError("PAYLOAD_TOO_LARGE", 413, "FILE_TOO_LARGE")
          : error.code === "LIMIT_FILE_COUNT" || error.code === "LIMIT_UNEXPECTED_FILE"
            ? AppError.badRequest("TOO_MANY_FILES")
            : AppError.badRequest("The application could not be read."),
      );
    }
    next(AppError.badRequest("The application could not be read."));
  });
};

const applicationBody = z.object({
  firstName: z.string().trim().min(1).max(100),
  lastName: z.string().trim().min(1).max(100),
  address: z.string().trim().max(300).optional().default(""),
  phone: z.string().trim().min(5).max(40),
  email: z.string().trim().toLowerCase().max(200).regex(EMAIL),
  message: z.string().trim().max(5000).optional().default(""),
  locale: z.enum(["de", "en", "ar", "tr"]).default("de"),
  consent: z.literal("true"),
  website: z.string().optional(),
});

const sizeText = (bytes: number) =>
  bytes >= 1024 * 1024 ? `${(bytes / (1024 * 1024)).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;

/**
 * Sends an application for one posting.
 *
 * Multipart: the fields below, the CV as `cv` and the extras as
 * `attachments`. Error messages for the file checks are codes (FILE_TOO_LARGE,
 * CV_REQUIRED, CV_TYPE, ATTACHMENT_TYPE, TOO_MANY_FILES) that the website
 * turns into text in the visitor's language.
 */
jobsRouter.post(
  "/posting/:slug/applications",
  jobApplicationRateLimit,
  validate({ params: slugParam }),
  receiveApplication,
  asyncHandler(async (req, res) => {
    const { slug } = validatedParams<{ slug: string }>(req);
    const parsed = applicationBody.safeParse(req.body);
    if (!parsed.success) {
      throw AppError.badRequest("Validation failed", {
        issues: parsed.error.issues.map((issue) => ({ path: issue.path.join("."), message: issue.message })),
      });
    }
    const body = parsed.data;

    const [job] = await db
      .select({ id: jobs.id, title: jobs.title, cvRequired: jobs.cvRequired })
      .from(jobs)
      .where(and(eq(jobs.slug, slug), live()))
      .limit(1);
    if (!job) throw AppError.notFound("Job");

    // A bot filled the hidden field: answer as if it worked, keep nothing.
    if (body.website) {
      logger.info({ job: slug }, "Job application dropped by the honeypot");
      res.status(201).json({ ok: true });
      return;
    }

    const uploads = (req.files ?? {}) as Record<string, Express.Multer.File[] | undefined>;
    const cv = uploads.cv?.[0];
    if (!cv && job.cvRequired) throw AppError.badRequest("CV_REQUIRED");

    const incoming: { file: Express.Multer.File; kind: JobApplicationFile["kind"] }[] = [
      ...(cv ? [{ file: cv, kind: "cv" as const }] : []),
      ...(uploads.attachments ?? []).map((file) => ({ file, kind: "attachment" as const })),
    ];

    // Every file is checked before any is written, so a refused upload leaves nothing behind.
    const checked = incoming.map(({ file, kind }) => {
      const format = file.size > 0 ? detectJobFile(file.buffer, kind) : null;
      if (!format) {
        throw new AppError("UNSUPPORTED_MEDIA_TYPE", 415, kind === "cv" ? "CV_TYPE" : "ATTACHMENT_TYPE");
      }
      return { file, kind, format };
    });

    const files: JobApplicationFile[] = [];
    for (const { file, kind, format } of checked) {
      files.push({
        kind,
        name: cleanFileName(file.originalname, format),
        storedName: await storeJobFile(file.buffer, format),
        contentType: format.contentType,
        bytes: file.size,
      });
    }

    const [created] = await db
      .insert(jobApplications)
      .values({
        jobId: job.id,
        jobTitle: job.title,
        firstName: body.firstName,
        lastName: body.lastName,
        address: body.address || null,
        phone: body.phone,
        email: body.email,
        message: body.message || null,
        locale: body.locale,
        files,
        consentAt: new Date(),
      })
      .returning({ id: jobApplications.id });

    const [office] = await db
      .select({ value: schema.siteSettings.value })
      .from(schema.siteSettings)
      .where(eq(schema.siteSettings.key, "contact.email"))
      .limit(1);
    const officeEmail = office?.value.trim();

    // The application is stored and visible in the dashboard either way; a
    // missing or failed notification is logged, never a reason to refuse it.
    if (officeEmail) {
      const mailed = await mailer.trySend({
        template: "job-application",
        to: officeEmail,
        payload: {
          jobTitle: job.title,
          name: `${body.firstName} ${body.lastName}`,
          email: body.email,
          phone: body.phone,
          address: body.address || undefined,
          message: body.message || undefined,
          files: files.map((f) => `${f.kind === "cv" ? "Lebenslauf" : "Anlage"}: ${f.name} (${sizeText(f.bytes)})`),
          locale: body.locale,
          dashboardUrl: `${env.WEB_ORIGIN}/de/admin/stellen?job=${job.id}&application=${created!.id}`,
        },
        locale: "de",
      });
      if (!mailed) logger.warn({ application: created!.id }, "Job application stored, but the office could not be mailed");
    } else {
      logger.warn({ application: created!.id }, "Job application stored without a notification: no contact.email in site settings");
    }

    logger.info({ application: created!.id, job: job.id, files: files.length }, "Job application received");
    res.status(201).json({ ok: true });
  }),
);

// ── Dashboard ────────────────────────────────────────────────────────────

const admin = Router();
admin.use(requireAuth, requirePermission("content.write"));
jobsRouter.use("/admin", admin);

admin.get(
  "/",
  asyncHandler(async (_req, res) => {
    const today = berlinToday();
    const rows = await db.select().from(jobs).where(isNull(jobs.deletedAt)).orderBy(asc(jobs.sortOrder), asc(jobs.createdAt));
    const counts = await db
      .select({
        jobId: jobApplications.jobId,
        total: count(),
        unread: sql<number>`count(*) filter (where ${jobApplications.readAt} is null)`.mapWith(Number),
      })
      .from(jobApplications)
      .groupBy(jobApplications.jobId);
    const byJob = new Map(counts.map((c) => [c.jobId, c]));

    const orphans = await db
      .select({ id: jobs.id, title: jobs.title, total: count() })
      .from(jobApplications)
      .innerJoin(jobs, eq(jobs.id, jobApplications.jobId))
      .where(sql`${jobs.deletedAt} is not null`)
      .groupBy(jobs.id, jobs.title);

    res.json({
      today,
      items: rows.map((job) => ({
        ...job,
        state: jobState(job, today),
        applications: byJob.get(job.id)?.total ?? 0,
        unread: byJob.get(job.id)?.unread ?? 0,
      })),
      deleted: orphans,
    });
  }),
);

const day = calendarDay;
const amount = z.number().min(0).max(1_000_000);

const jobBody = z.object({
  title: z.string().trim().min(2).max(160),
  summary: z.string().trim().max(400).default(""),
  description: z.string().max(40_000).default(""),
  tasks: z.string().max(40_000).default(""),
  requirements: z.string().max(40_000).default(""),
  offer: z.string().max(40_000).default(""),
  location: z.string().trim().max(120).default(""),
  employmentType: z.enum(EMPLOYMENT_TYPES).default("full_time"),
  category: z.string().trim().max(60).default(""),
  startNow: z.boolean().default(false),
  startDate: day.nullable().default(null),
  weeklyHours: z.string().trim().max(20).default(""),
  workingTimes: z.string().trim().max(160).default(""),
  salaryMin: amount.nullable().default(null),
  salaryMax: amount.nullable().default(null),
  salaryUnit: z.enum(SALARY_UNITS).default("hour"),
  contractKind: z.enum(CONTRACT_KINDS).nullable().default(null),
  contractMonths: z.number().int().min(1).max(60).nullable().default(null),
  openings: z.number().int().min(1).max(99).nullable().default(null),
  experienceYears: z.number().int().min(0).max(20).nullable().default(null),
  licences: z.array(z.enum(JOB_LICENCES)).max(JOB_LICENCES.length).default([]),
  languages: z
    .array(z.object({ code: z.enum(JOB_LANGUAGE_CODES), level: z.enum(LANGUAGE_LEVELS) }))
    .max(JOB_LANGUAGE_CODES.length)
    .default([]),
  benefits: z.array(z.enum(JOB_BENEFITS)).max(JOB_BENEFITS.length).default([]),
  applyBy: day.nullable().default(null),
  cvRequired: z.boolean().default(true),
  contactName: z.string().trim().max(120).default(""),
  contactPhone: z.string().trim().max(40).default(""),
  contactEmail: z.union([z.literal(""), z.string().trim().toLowerCase().max(200).regex(EMAIL)]).default(""),
  isActive: z.boolean().default(true),
  pausedUntil: day.nullable().default(null),
});

type JobBody = z.infer<typeof jobBody>;
type JobRow = typeof jobs.$inferSelect;

const unique = <T>(list: T[], key: (item: T) => string) => list.filter((item, i) => list.findIndex((other) => key(other) === key(item)) === i);
const decimal = (value: number | null) => (value === null ? null : value.toFixed(2));
const asNumber = (value: string | null) => (value === null ? null : Number(value));

function jobValues(body: Partial<JobBody>, current: JobRow | null) {
  const { description, tasks, requirements, offer, salaryMin, salaryMax, licences, languages, benefits, isActive, pausedUntil, contractMonths, ...rest } = body;

  const min = salaryMin !== undefined ? salaryMin : asNumber(current?.salaryMin ?? null);
  const max = salaryMax !== undefined ? salaryMax : asNumber(current?.salaryMax ?? null);
  if (min !== null && max !== null && max < min) throw AppError.badRequest("SALARY_RANGE");

  const kind = body.contractKind !== undefined ? body.contractKind : (current?.contractKind ?? null);
  const months = kind === "fixed_term" ? (contractMonths !== undefined ? contractMonths : (current?.contractMonths ?? null)) : null;
  const active = isActive !== undefined ? isActive : (current?.isActive ?? true);

  return {
    ...rest,
    ...(description !== undefined ? { description: cleanRichText(description) } : {}),
    ...(tasks !== undefined ? { tasks: cleanRichText(tasks) } : {}),
    ...(requirements !== undefined ? { requirements: cleanRichText(requirements) } : {}),
    ...(offer !== undefined ? { offer: cleanRichText(offer) } : {}),
    ...(salaryMin !== undefined ? { salaryMin: decimal(salaryMin) } : {}),
    ...(salaryMax !== undefined ? { salaryMax: decimal(salaryMax) } : {}),
    ...(licences !== undefined ? { licences: unique(licences, (l) => l) } : {}),
    ...(languages !== undefined ? { languages: unique(languages, (l) => l.code) } : {}),
    ...(benefits !== undefined ? { benefits: unique(benefits, (b) => b) } : {}),
    ...(isActive !== undefined ? { isActive } : {}),
    ...(active ? (isActive !== undefined || pausedUntil !== undefined ? { pausedUntil: null } : {}) : pausedUntil !== undefined ? { pausedUntil } : {}),
    ...(months !== (current?.contractMonths ?? null) || contractMonths !== undefined ? { contractMonths: months } : {}),
  };
}

const actorOf = (req: { user?: { id: string; email: string } }) => ({ id: req.user!.id, email: req.user!.email });

admin.post(
  "/",
  validate({ body: jobBody }),
  asyncHandler(async (req, res) => {
    const body = req.body as JobBody;
    const values = jobValues(body, null);
    const [last] = await db.select({ value: max(jobs.sortOrder) }).from(jobs);
    const [created] = await db
      .insert(jobs)
      .values({ ...values, title: body.title, slug: await freeSlug(body.title), sortOrder: (last?.value ?? 0) + 1 })
      .returning();

    await recordAudit({
      actor: actorOf(req),
      action: "job.created",
      entityType: "job",
      entityId: created!.id,
      changes: { title: created!.title },
      ipAddress: req.ip,
      requestId: req.requestId,
    });

    res.status(201).json({ job: created });
  }),
);

const idParam = z.object({ id: z.string().uuid() });

admin.post(
  "/order",
  validate({ body: z.object({ ids: z.array(z.string().uuid()).min(1).max(500) }) }),
  asyncHandler(async (req, res) => {
    const { ids } = req.body as { ids: string[] };
    if (new Set(ids).size !== ids.length) throw AppError.badRequest("Duplicate ids");
    await db.transaction(async (tx) => {
      const found = await tx.select({ id: jobs.id }).from(jobs).where(and(inArray(jobs.id, ids), isNull(jobs.deletedAt)));
      if (found.length !== ids.length) throw AppError.notFound("Job");
      for (const [index, id] of ids.entries()) {
        await tx.update(jobs).set({ sortOrder: index + 1 }).where(eq(jobs.id, id));
      }
      await recordAudit(
        {
          actor: actorOf(req),
          action: "job.reordered",
          entityType: "job",
          entityId: ids[0]!,
          changes: { order: ids },
          ipAddress: req.ip,
          requestId: req.requestId,
        },
        tx,
      );
    });
    res.status(204).end();
  }),
);

admin.patch(
  "/:id",
  validate({ params: idParam, body: jobBody.partial() }),
  asyncHandler(async (req, res) => {
    const { id } = validatedParams<{ id: string }>(req);
    const body = req.body as Partial<JobBody>;

    const updated = await db.transaction(async (tx) => {
      const [current] = await tx.select().from(jobs).where(and(eq(jobs.id, id), isNull(jobs.deletedAt))).for("update");
      if (!current) throw AppError.notFound("Job");

      const slug = body.title && body.title !== current.title ? await freeSlug(body.title, id, tx) : current.slug;
      const values = { ...jobValues(body, current), slug };
      const [saved] = await tx.update(jobs).set({ ...values, updatedAt: new Date() }).where(eq(jobs.id, id)).returning();
      await recordAudit({
        actor: actorOf(req),
        action: "job.updated",
        entityType: "job",
        entityId: id,
        entityLabel: saved!.title,
        changes: diffFields(current, values),
        ipAddress: req.ip,
        requestId: req.requestId,
      }, tx);
      return saved;
    });

    res.json({ job: { ...updated!, state: jobState(updated!) } });
  }),
);

admin.post(
  "/:id/duplicate",
  validate({ params: idParam }),
  asyncHandler(async (req, res) => {
    const { id } = validatedParams<{ id: string }>(req);
    const [source] = await db.select().from(jobs).where(and(eq(jobs.id, id), isNull(jobs.deletedAt))).limit(1);
    if (!source) throw AppError.notFound("Job");

    const { id: _id, slug: _slug, createdAt: _createdAt, updatedAt: _updatedAt, deletedAt: _deletedAt, sortOrder, ...copy } = source;
    const title = `${source.title} (Kopie)`.slice(0, 160);
    await db.update(jobs).set({ sortOrder: sql`${jobs.sortOrder} + 1` }).where(and(isNull(jobs.deletedAt), sql`${jobs.sortOrder} > ${sortOrder}`));
    const [created] = await db
      .insert(jobs)
      .values({ ...copy, title, slug: await freeSlug(title), isActive: false, pausedUntil: null, sortOrder: sortOrder + 1 })
      .returning();

    await recordAudit({
      actor: actorOf(req),
      action: "job.duplicated",
      entityType: "job",
      entityId: created!.id,
      changes: { from: source.title, title },
      ipAddress: req.ip,
      requestId: req.requestId,
    });

    res.status(201).json({ job: created });
  }),
);

admin.delete(
  "/:id",
  validate({ params: idParam }),
  asyncHandler(async (req, res) => {
    const { id } = validatedParams<{ id: string }>(req);
    const [current] = await db.select().from(jobs).where(and(eq(jobs.id, id), isNull(jobs.deletedAt))).limit(1);
    if (!current) throw AppError.notFound("Job");

    await db
      .update(jobs)
      .set({ deletedAt: new Date(), isActive: false, slug: `${current.slug}--deleted-${id.slice(0, 8)}`, updatedAt: new Date() })
      .where(eq(jobs.id, id));

    await recordAudit({
      actor: actorOf(req),
      action: "job.deleted",
      entityType: "job",
      entityId: id,
      changes: { title: current.title },
      ipAddress: req.ip,
      requestId: req.requestId,
    });

    res.status(204).end();
  }),
);

type ApplicationRow = typeof jobApplications.$inferSelect;

const presentApplication = ({ files, ...rest }: ApplicationRow) => ({
  ...rest,
  files: files.map((f, index) => ({ index, kind: f.kind, name: f.name, contentType: f.contentType, bytes: f.bytes })),
});

admin.get(
  "/applications",
  validate({ query: z.object({ jobId: z.string().uuid().optional() }) }),
  asyncHandler(async (req, res) => {
    const { jobId } = validatedQuery<{ jobId?: string }>(req);
    const rows = await db
      .select()
      .from(jobApplications)
      .where(jobId ? eq(jobApplications.jobId, jobId) : undefined)
      .orderBy(desc(jobApplications.createdAt))
      .limit(2000);
    res.json({ items: rows.map(presentApplication) });
  }),
);

admin.post(
  "/applications/:id/read",
  validate({ params: idParam }),
  asyncHandler(async (req, res) => {
    const { id } = validatedParams<{ id: string }>(req);
    await db
      .update(jobApplications)
      .set({ readAt: new Date() })
      .where(and(eq(jobApplications.id, id), isNull(jobApplications.readAt)));
    res.status(204).end();
  }),
);

const applicationPatch = z
  .object({
    status: z.enum(APPLICATION_STATUSES).optional(),
    interviewAt: z.string().datetime({ offset: true }).nullable().optional(),
  })
  .refine((body) => body.status !== undefined || body.interviewAt !== undefined, { message: "Nothing to change" });

admin.patch(
  "/applications/:id",
  validate({ params: idParam, body: applicationPatch }),
  asyncHandler(async (req, res) => {
    const { id } = validatedParams<{ id: string }>(req);
    const body = req.body as z.infer<typeof applicationPatch>;

    const saved = await db.transaction(async (tx) => {
      const [current] = await tx.select().from(jobApplications).where(eq(jobApplications.id, id)).for("update");
      if (!current) throw AppError.notFound("Application");
      const values = {
        ...(body.status !== undefined ? { status: body.status } : {}),
        ...(body.interviewAt !== undefined ? { interviewAt: body.interviewAt === null ? null : new Date(body.interviewAt) } : {}),
        readAt: current.readAt ?? new Date(),
      };
      const [row] = await tx.update(jobApplications).set(values).where(eq(jobApplications.id, id)).returning();
      await recordAudit(
        {
          actor: actorOf(req),
          action: "job_application.updated",
          entityType: "job_application",
          entityId: id,
          entityLabel: `${current.firstName} ${current.lastName}`,
          changes: diffFields(
            { status: current.status, interviewAt: current.interviewAt?.toISOString() ?? null },
            {
              ...(body.status !== undefined ? { status: body.status } : {}),
              ...(body.interviewAt !== undefined ? { interviewAt: body.interviewAt } : {}),
            },
          ),
          ipAddress: req.ip,
          requestId: req.requestId,
        },
        tx,
      );
      return row!;
    });

    res.json({ application: presentApplication(saved) });
  }),
);

admin.post(
  "/applications/:id/notes",
  validate({ params: idParam, body: z.object({ text: z.string().trim().min(1).max(2000) }) }),
  asyncHandler(async (req, res) => {
    const { id } = validatedParams<{ id: string }>(req);
    const { text } = req.body as { text: string };
    const [author] = await db.select({ name: schema.users.fullName }).from(schema.users).where(eq(schema.users.id, req.user!.id)).limit(1);

    const saved = await db.transaction(async (tx) => {
      const [current] = await tx.select().from(jobApplications).where(eq(jobApplications.id, id)).for("update");
      if (!current) throw AppError.notFound("Application");
      if (current.notes.length >= 200) throw AppError.badRequest("Too many notes");
      const note = { id: randomUUID(), text, at: new Date().toISOString(), byId: req.user!.id, byName: author?.name || req.user!.email };
      const [row] = await tx
        .update(jobApplications)
        .set({ notes: [...current.notes, note], readAt: current.readAt ?? new Date() })
        .where(eq(jobApplications.id, id))
        .returning();
      await recordAudit(
        {
          actor: actorOf(req),
          action: "job_application.note_added",
          entityType: "job_application",
          entityId: id,
          changes: { note: note.id },
          ipAddress: req.ip,
          requestId: req.requestId,
        },
        tx,
      );
      return row!;
    });

    res.status(201).json({ application: presentApplication(saved) });
  }),
);

admin.delete(
  "/applications/:id/notes/:noteId",
  validate({ params: z.object({ id: z.string().uuid(), noteId: z.string().uuid() }) }),
  asyncHandler(async (req, res) => {
    const { id, noteId } = validatedParams<{ id: string; noteId: string }>(req);
    const saved = await db.transaction(async (tx) => {
      const [current] = await tx.select().from(jobApplications).where(eq(jobApplications.id, id)).for("update");
      if (!current) throw AppError.notFound("Application");
      const note = current.notes.find((n) => n.id === noteId);
      if (!note) throw AppError.notFound("Note");
      const [row] = await tx
        .update(jobApplications)
        .set({ notes: current.notes.filter((n) => n.id !== noteId) })
        .where(eq(jobApplications.id, id))
        .returning();
      await recordAudit(
        {
          actor: actorOf(req),
          action: "job_application.note_deleted",
          entityType: "job_application",
          entityId: id,
          changes: { note: noteId, text: note.text },
          ipAddress: req.ip,
          requestId: req.requestId,
        },
        tx,
      );
      return row!;
    });
    res.json({ application: presentApplication(saved) });
  }),
);

admin.delete(
  "/applications/:id",
  validate({ params: idParam }),
  asyncHandler(async (req, res) => {
    const { id } = validatedParams<{ id: string }>(req);
    const [gone] = await db.delete(jobApplications).where(eq(jobApplications.id, id)).returning();
    if (!gone) throw AppError.notFound("Application");

    for (const file of gone.files) {
      await deleteJobFile(file.storedName).catch((error: unknown) =>
        logger.error({ err: error, application: id }, "Deleted application left a file on disk"),
      );
    }

    await recordAudit({
      actor: actorOf(req),
      action: "job_application.deleted",
      entityType: "job_application",
      entityId: id,
      changes: { name: `${gone.firstName} ${gone.lastName}`, job: gone.jobTitle, files: gone.files.length },
      ipAddress: req.ip,
      requestId: req.requestId,
    });

    res.status(204).end();
  }),
);

/** One file of an application, as a download. Who fetched which CV is audited. */
admin.get(
  "/applications/:id/files/:index",
  validate({ params: z.object({ id: z.string().uuid(), index: z.coerce.number().int().min(0).max(20) }) }),
  asyncHandler(async (req, res) => {
    const { id, index } = validatedParams<{ id: string; index: number }>(req);
    const [row] = await db.select({ files: jobApplications.files }).from(jobApplications).where(eq(jobApplications.id, id)).limit(1);
    const file = row?.files[index];
    if (!file) throw AppError.notFound("File");

    let bytes: Buffer;
    try {
      bytes = await readJobFile(file.storedName);
    } catch (error) {
      logger.error({ err: error, application: id, index }, "Job application file missing on disk");
      throw AppError.notFound("File");
    }

    await recordAudit({
      actor: { id: req.user!.id, email: req.user!.email },
      action: "job_application.file_downloaded",
      entityType: "job_application",
      entityId: id,
      changes: { file: file.name },
      ipAddress: req.ip,
      requestId: req.requestId,
    });

    res
      .set({
        "Content-Type": file.contentType,
        "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(file.name)}`,
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
      })
      .send(bytes);
  }),
);
