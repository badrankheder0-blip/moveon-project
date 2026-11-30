import { env } from "@mon/config";
import { db, schema } from "@mon/db";
import { and, asc, eq, isNotNull, sql } from "drizzle-orm";

import { logger } from "../../lib/logger.js";
import { mailer } from "../../lib/mailer.js";

const { employees, orders, orderTeamOffers, teams } = schema;
type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

export async function setTeamOffer(tx: Tx, orderId: string, team: { id: string; name: string } | null, areaName: string | null) {
  await tx.update(orderTeamOffers).set({
    isCurrent: false,
    status: sql`case when ${orderTeamOffers.status} = 'pending' then 'withdrawn' else ${orderTeamOffers.status} end`,
  }).where(and(eq(orderTeamOffers.orderId, orderId), eq(orderTeamOffers.isCurrent, true)));

  if (team) {
    await tx.insert(orderTeamOffers).values({ orderId, teamId: team.id, teamName: team.name, areaName });
  }
}

export function teamOfferHistory(orderId: string) {
  return db.select({
    teamName: orderTeamOffers.teamName,
    areaName: orderTeamOffers.areaName,
    status: orderTeamOffers.status,
    createdAt: orderTeamOffers.createdAt,
    decidedAt: orderTeamOffers.decidedAt,
    decidedByName: orderTeamOffers.decidedByName,
  }).from(orderTeamOffers).where(eq(orderTeamOffers.orderId, orderId)).orderBy(asc(orderTeamOffers.createdAt));
}

export async function notifyTeamOffer(orderId: string): Promise<void> {
  try {
    const rows = await db.selectDistinct({ email: employees.email, reference: orders.reference })
      .from(orderTeamOffers)
      .innerJoin(orders, eq(orders.id, orderTeamOffers.orderId))
      .innerJoin(teams, and(eq(teams.id, orderTeamOffers.teamId), eq(teams.isActive, true)))
      .innerJoin(employees, and(eq(employees.teamId, teams.id), eq(employees.isActive, true)))
      .where(and(
        eq(orderTeamOffers.orderId, orderId),
        eq(orderTeamOffers.isCurrent, true),
        eq(orderTeamOffers.status, "pending"),
        eq(orders.teamId, teams.id),
        isNotNull(employees.email),
      ));
    await Promise.all(rows.map(({ email, reference }) => mailer.trySend({
      template: "team-offer",
      to: email!,
      locale: "de",
      payload: { reference, crewUrl: new URL("/de/crew", env.WEB_ORIGIN).href },
    })));
  } catch (error) {
    logger.warn({ err: error, orderId }, "Could not email the assigned team about its offer");
  }
}
