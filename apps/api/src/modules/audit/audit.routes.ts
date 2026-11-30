import { AUDIT_KINDS, PAYMENT_ACTIONS, type AuditKind } from "@mon/core";
import { db, schema } from "@mon/db";
import { and, asc, desc, eq, gte, ilike, inArray, isNotNull, lt, ne, not, or, sql, type SQL } from "drizzle-orm";
import { Router } from "express";
import { z } from "zod";

import { asyncHandler } from "../../middleware/error-handler.js";
import { requireAuth } from "../../middleware/require-auth.js";
import { requirePermission } from "../../middleware/require-permission.js";
import { validate, validatedQuery } from "../../middleware/validate.js";

const { auditLogs, users } = schema;

/**
 * Reading the audit trail.
 *
 * Read-only by construction: there is no route here that writes, edits or
 * deletes an entry. Entries are only ever created by `recordAudit`, inside the
 * transaction of the change they describe, so the trail cannot be tidied up
 * from the same screen that displays it — and the database refuses any UPDATE,
 * DELETE or TRUNCATE of the table (migration 0022).
 *
 * Only the owner reads it: `audit.read` is granted to `super_admin` alone, so
 * a full admin gets 403 here just as on the page.
 *
 * What it shows is the management side: actions by staff accounts. A
 * customer booking or editing their own profile is not part of it.
 */
export const auditRouter: Router = Router();

auditRouter.use(requireAuth, requirePermission("audit.read"));

/**
 * Each kind of action as SQL, in the order `auditKindOf` (@mon/core) checks
 * them: an action is the first kind it matches, and an update is whatever
 * matched none.
 */
const KIND_MATCH: Record<Exclude<AuditKind, "update">, SQL> = {
  approval: sql`${auditLogs.action} like 'approval.%'`,
  export: sql`${auditLogs.action} like '%export%'`,
  import: sql`${auditLogs.action} like '%import%'`,
  payment: or(sql`${auditLogs.action} like 'payment.%'`, inArray(auditLogs.action, [...PAYMENT_ACTIONS]))!,
  delete: sql`${auditLogs.action} like '%.deleted'`,
  create: sql`${auditLogs.action} like '%.created'`,
};

const KIND_ORDER = ["approval", "export", "import", "payment", "delete", "create"] as const;

export function kindCondition(kind: AuditKind): SQL {
  if (kind === "update") return and(...KIND_ORDER.map((earlier) => not(KIND_MATCH[earlier])))!;
  const earlier = KIND_ORDER.slice(0, KIND_ORDER.indexOf(kind));
  return and(KIND_MATCH[kind], ...earlier.map((other) => not(KIND_MATCH[other])))!;
}

/**
 * Management users only: an entry by an account that is (still) a customer,
 * or by the system on nobody's behalf, is left out. An entry whose account has
 * since been deleted stays — it was staff when it was written, as far as
 * anyone can tell, and hiding it would hide exactly what an investigation
 * needs.
 */
export const BY_STAFF = and(eq(auditLogs.actorIsSystem, false), or(sql`${users.role} is null`, ne(users.role, "customer")))!;

/**
 * Keyset cursor: the last row's timestamp and id.
 *
 * The id breaks ties — several entries written by one request share a
 * timestamp to the microsecond, and a timestamp-only cursor would skip or
 * repeat them at a page boundary. The timestamp travels as Postgres's own text
 * with full microsecond precision; a JavaScript Date would round it to the
 * millisecond and silently move the boundary.
 */
const CURSOR_PATTERN =
  /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z)_([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i;

const listQuery = z
  .object({
    action: z.string().trim().min(1).max(80).optional(),
    /** Create, update, delete, payment, export or approval (see @mon/core `auditKindOf`). */
    kind: z.enum(AUDIT_KINDS).optional(),
    actorId: z.string().uuid().optional(),
    /** All entries about one thing, e.g. an order's history on its page. */
    entityType: z.string().trim().min(1).max(60).optional(),
    entityId: z.string().trim().min(1).max(120).optional(),
    // Instants, not calendar days: the browser turns the viewer's chosen days
    // into their own midnights, so "today" means the viewer's today.
    from: z.string().datetime({ offset: true }).optional(),
    to: z.string().datetime({ offset: true }).optional(),
    search: z.string().trim().max(120).optional(),
    cursor: z.string().regex(CURSOR_PATTERN).optional(),
    limit: z.coerce.number().int().min(1).max(100).default(50),
  })
  .refine((query) => !query.from || !query.to || new Date(query.from) < new Date(query.to), {
    message: "`from` must be before `to`.",
    path: ["to"],
  });

type ListQuery = z.infer<typeof listQuery>;

/** Microsecond UTC text, the format the cursor carries. */
const createdAtText = sql<string>`to_char(${auditLogs.createdAt} at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`;

auditRouter.get(
  "/",
  validate({ query: listQuery }),
  asyncHandler(async (req, res) => {
    const query = validatedQuery<ListQuery>(req);
    const conditions: SQL[] = [BY_STAFF];

    if (query.action) conditions.push(eq(auditLogs.action, query.action));
    if (query.kind) conditions.push(kindCondition(query.kind));
    if (query.actorId) conditions.push(eq(auditLogs.actorId, query.actorId));
    if (query.entityType) conditions.push(eq(auditLogs.entityType, query.entityType));
    if (query.entityId) conditions.push(eq(auditLogs.entityId, query.entityId));
    if (query.from) conditions.push(gte(auditLogs.createdAt, new Date(query.from)));
    if (query.to) conditions.push(lt(auditLogs.createdAt, new Date(query.to)));

    if (query.search) {
      // Escaped so a `%` or `_` typed into the box is searched for, not
      // treated as a wildcard that matches every row.
      const term = `%${query.search.replace(/[\\%_]/g, "\\$&")}%`;
      conditions.push(
        or(
          ilike(auditLogs.action, term),
          ilike(auditLogs.entityType, term),
          ilike(auditLogs.entityId, term),
          ilike(auditLogs.entityLabel, term),
          ilike(auditLogs.actorEmail, term),
          ilike(users.fullName, term),
        )!,
      );
    }

    if (query.cursor) {
      const [, at, id] = CURSOR_PATTERN.exec(query.cursor)!;
      conditions.push(
        sql`(${auditLogs.createdAt}, ${auditLogs.id}) < (${at}::timestamptz, ${id}::uuid)`,
      );
    }

    const rows = await db
      .select({
        id: auditLogs.id,
        createdAt: auditLogs.createdAt,
        cursorAt: createdAtText,
        action: auditLogs.action,
        entityType: auditLogs.entityType,
        entityId: auditLogs.entityId,
        entityLabel: auditLogs.entityLabel,
        changes: auditLogs.changes,
        actorId: auditLogs.actorId,
        actorEmail: auditLogs.actorEmail,
        actorIsSystem: auditLogs.actorIsSystem,
        // The name is read live from the account; the email was captured at
        // the time, so an entry still says who acted after the account is
        // renamed or deleted.
        actorName: users.fullName,
        ipAddress: auditLogs.ipAddress,
        requestId: auditLogs.requestId,
      })
      .from(auditLogs)
      .leftJoin(users, eq(users.id, auditLogs.actorId))
      .where(conditions.length > 0 ? and(...conditions) : undefined)
      .orderBy(desc(auditLogs.createdAt), desc(auditLogs.id))
      // One extra row tells us whether another page exists.
      .limit(query.limit + 1);

    const hasMore = rows.length > query.limit;
    const page = hasMore ? rows.slice(0, query.limit) : rows;
    const last = page.at(-1);

    res.json({
      items: page.map(({ cursorAt: _cursorAt, changes, ...row }) => ({
        ...row,
        changes: parseChanges(changes),
      })),
      nextCursor: hasMore && last ? `${last.cursorAt}_${last.id}` : undefined,
    });
  }),
);

/**
 * What the filters can offer: the actions and actors that actually occur.
 *
 * Read from the table rather than from a list in the code, so an action added
 * to some module next month is filterable the day it is first written.
 */
auditRouter.get(
  "/facets",
  asyncHandler(async (_req, res) => {
    const [actions, actors] = await Promise.all([
      db
        .selectDistinct({ action: auditLogs.action })
        .from(auditLogs)
        .leftJoin(users, eq(users.id, auditLogs.actorId))
        .where(BY_STAFF)
        .orderBy(asc(auditLogs.action)),
      db
        .selectDistinct({
          id: users.id,
          email: users.email,
          fullName: users.fullName,
        })
        .from(auditLogs)
        .innerJoin(users, eq(users.id, auditLogs.actorId))
        .where(and(isNotNull(auditLogs.actorId), ne(users.role, "customer")))
        .orderBy(asc(users.fullName))
        // Actors are overwhelmingly staff; the cap only stops a pathological
        // table from turning a dropdown into a download.
        .limit(200),
    ]);

    res.json({ actions: actions.map((row) => row.action), actors });
  }),
);

/**
 * `changes` is stored as JSON text. An entry that somehow is not valid JSON
 * is still shown — as the raw text — rather than failing the whole page.
 */
function parseChanges(value: string | null): unknown {
  if (value === null) return null;

  try {
    return JSON.parse(value) as unknown;
  } catch {
    return value;
  }
}
