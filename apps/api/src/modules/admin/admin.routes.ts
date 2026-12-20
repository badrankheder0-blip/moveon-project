import { isStaffRole } from "@mon/core";
import { db, schema } from "@mon/db";
import { and, asc, count, desc, eq, gte, isNull, lte, or, sql } from "drizzle-orm";
import { Router } from "express";
import { z } from "zod";

import { AppError } from "../../lib/errors.js";
import { asyncHandler } from "../../middleware/error-handler.js";
import { requireAuth } from "../../middleware/require-auth.js";
import { requireAnyPermission } from "../../middleware/require-permission.js";
import { validate, validatedQuery } from "../../middleware/validate.js";
import { billedAmount } from "../invoices/invoices.service.js";
import { companySampleKeys } from "../site/company-samples.js";
import { STATS_ORDER_LIMIT } from "./stats-limit.js";
import { calendarDay } from "../../lib/schemas.js";

const { orders, teams, leads, dateChangeRequests, approvalRequests } = schema;

/**
 * What the admin dashboard's frame and overview read.
 *
 * The overview is computed in the browser from the orders of the period, as
 * the admin prototype computes it, so the cards, the chart and the lists all
 * agree to the cent; this endpoint returns exactly those orders and nothing
 * the caller may not see.
 */
export const adminRouter: Router = Router();

adminRouter.use(requireAuth);

/**
 * The sidebar's badges. Each count only for a caller who may open the screen
 * it badges, so a role without the inbox never learns how full it is.
 */
adminRouter.get(
  "/counts",
  asyncHandler(async (req, res) => {
    const role = req.verifiedRole;
    if (!role || !isStaffRole(role)) throw AppError.forbidden();
    // The capabilities resolved for this request: a member counts only what their pages open.
    const perms = req.verifiedPermissions ?? [];

    const money = perms.includes("payments.read");
    const [newOrders, unreadInbox, pendingApprovals, undatedOrders, invoiceDrafts, refundsDue, companySamples] = await Promise.all([
      perms.includes("orders.read")
        ? db.select({ n: count() }).from(orders).where(eq(orders.status, "quoted")).then((rows) => rows[0]?.n ?? 0)
        : Promise.resolve(0),
      perms.includes("messages.read")
        ? db.select({ n: count() }).from(leads).where(eq(leads.status, "new")).then((rows) => rows[0]?.n ?? 0)
        : Promise.resolve(0),
      // Requests waiting for a decision: the owner's to make, so only the owner's badge.
      role === "super_admin"
        ? db.select({ n: count() }).from(approvalRequests).where(eq(approvalRequests.status, "pending")).then((rows) => rows[0]?.n ?? 0)
        : Promise.resolve(0),
      // Confirmed work nobody has put in the calendar yet (an accepted quote, say).
      perms.includes("orders.read")
        ? db.select({ n: count() }).from(orders).where(and(eq(orders.status, "confirmed"), isNull(orders.scheduledDate))).then((rows) => rows[0]?.n ?? 0)
        : Promise.resolve(0),
      // Invoices drafted (by hand or after an order was completed) and not sent yet.
      money ? db.select({ n: count() }).from(schema.invoices).where(eq(schema.invoices.status, "draft")).then((rows) => rows[0]?.n ?? 0) : Promise.resolve(0),
      // Orders that hold more money than they bill: a refund is owed.
      money ? db.select({ n: count() }).from(orders).where(sql`coalesce(${orders.paidAmount}, 0) > ${billedAmount}`).then((rows) => rows[0]?.n ?? 0) : Promise.resolve(0),
      // Example company data still in place: the owner's to replace before customers see it.
      role === "super_admin" ? companySampleKeys() : Promise.resolve([] as string[]),
    ]);

    res.json({ newOrders, unreadInbox, pendingApprovals, undatedOrders, invoiceDrafts, refundsDue, companySamples });
  }),
);

const overviewQuery = z.object({
  /** How far back the period starts, in days; the previous period doubles it. */
  days: z.coerce.number().int().min(7).max(400).default(30),
  from: calendarDay.optional(),
});

/** "2026-10-25" for a Date, in UTC, the way `date` columns compare. */
const isoDay = (date: Date) => date.toISOString().slice(0, 10);

// Read by the Statistics page (the old overview's figures live there now), so
// whoever may open Statistics (`payments.read`) may read it too.
adminRouter.get(
  "/overview",
  requireAnyPermission("orders.read", "payments.read"),
  validate({ query: overviewQuery }),
  asyncHandler(async (req, res) => {
    const { days, from: since } = validatedQuery<z.infer<typeof overviewQuery>>(req);
    const today = new Date();
    // The period and the one before it, so every card can show its change.
    const from = since ? new Date(`${since}T00:00:00Z`) : new Date(today.getTime() - 2 * (days + 1) * 864e5);
    const soon = new Date(today.getTime() + 15 * 864e5);

    const rows = await db
      .select({
        id: orders.id,
        reference: orders.reference,
        status: orders.status,
        serviceType: orders.serviceType,
        totalGross: orders.totalGross,
        contactName: orders.contactName,
        originAddress: orders.originAddress,
        destinationAddress: orders.destinationAddress,
        scheduledDate: orders.scheduledDate,
        scheduledTime: orders.scheduledTime,
        scheduledSecondDate: orders.scheduledSecondDate,
        teamId: orders.teamId,
        createdAt: orders.createdAt,
      })
      .from(orders)
      .where(
        or(
          gte(orders.createdAt, from),
          and(gte(orders.scheduledDate, isoDay(today)), lte(orders.scheduledDate, isoDay(soon))),
        ),
      )
      .orderBy(desc(orders.createdAt))
      // One over the cap tells whether it was reached.
      .limit(STATS_ORDER_LIMIT + 1);
    const truncated = rows.length > STATS_ORDER_LIMIT;
    if (truncated) rows.length = STATS_ORDER_LIMIT;

    const [teamRows, pending] = await Promise.all([
      db
        .select({ id: teams.id, name: teams.name, area: teams.area })
        .from(teams)
        .where(eq(teams.isActive, true))
        .orderBy(asc(teams.sortOrder), asc(teams.name)),
      db
        .select({ orderId: dateChangeRequests.orderId })
        .from(dateChangeRequests)
        .where(and(eq(dateChangeRequests.status, "requested"), isNull(dateChangeRequests.decidedAt)))
        .orderBy(asc(dateChangeRequests.createdAt)),
    ]);

    res.json({
      orders: rows,
      truncated,
      teams: teamRows,
      dateRequests: { count: pending.length, firstOrderId: pending[0]?.orderId ?? null },
    });
  }),
);
