import { exportNeedsApproval } from "@mon/core";
import { db, schema } from "@mon/db";
import { and, desc, eq, isNull, sql, type SQL } from "drizzle-orm";

import { AppError } from "../../lib/errors.js";
import { logger } from "../../lib/logger.js";
import { feedRoom, publishToMany } from "../../realtime/gateway.js";
import { recordAudit } from "../audit/audit.service.js";
import { runInvoiceImport, type ImportApprovalRow, type ImportRow } from "../invoices/invoice-import.js";
import { sendCancellationInvoice } from "../invoices/invoice-cancellation.js";
import { changeInvoiceStatus, issueInvoice, sendInvoicePaidReceipt, type ActorContext, type InvoiceDraft, type InvoiceStatusChange } from "../invoices/invoices.service.js";
import { sendPaymentReceiptMail } from "../orders/order-mail.js";
import { recordPayment, type PaymentInput } from "../payments/payments.service.js";

const { approvalRequests, users } = schema;

/**
 * Super-admin approval for sensitive money actions.
 *
 * The Super Admin can act directly. Everyone else must request approval for
 * manual invoice or payment changes, and for each import or export.
 *
 * What waits:
 *   - issuing an invoice by hand                     ("invoice.create")
 *   - changing an invoice by hand: paid / unpaid / sent / cancelled
 *                                                    ("invoice.status")
 *   - entering a payment by hand (cash on site)      ("payment.record")
 *   - exporting invoices for the accountant (DATEV)  ("export.datev")
 *   - exporting a report                             ("export.reports")
 *
 * Online payments recorded by a payment provider never come through here.
 *
 * Nothing takes effect while a request is pending. Approving runs exactly the
 * stored request, inside the approval's own transaction, as the employee who
 * asked — so the invoice, the payment and their audit entries are what they
 * would have been, plus who approved them. Rejecting changes nothing. An
 * export, once approved, is a one-time permission the employee then uses.
 */

export const APPROVAL_KINDS = ["invoice.create", "invoice.status", "payment.record", "export.datev", "export.data", "export.document", "import.invoices"] as const;

export type ApprovalKind = (typeof APPROVAL_KINDS)[number];

/** The kinds that are a one-time permission to download, used up by the download. */
export type ExportKind = Extract<ApprovalKind, "export.datev" | "export.data" | "export.document">;

export type ApprovalRow = typeof approvalRequests.$inferSelect;

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

/** Who is asking, as the route knows them. */
export interface Requester {
  id: string;
  email: string;
  ipAddress?: string | undefined;
  requestId?: string | undefined;
}

/** The account must wait unless it is an active Super Admin. */
export async function ownerApprovalRequired(userId: string): Promise<boolean> {
  const [row] = await db.select({ role: users.role, status: users.status }).from(users).where(eq(users.id, userId)).limit(1);
  if (!row || row.status !== "active") return true;
  return exportNeedsApproval(row.role);
}

/** Whether the caller is the owner. Read fresh, never from the token. */
export async function isOwner(userId: string): Promise<boolean> {
  const [row] = await db.select({ role: users.role, status: users.status }).from(users).where(eq(users.id, userId)).limit(1);
  return row?.role === "super_admin" && row.status === "active";
}

/** The request as the screens show it. */
export function presentApproval(row: ApprovalRow, deciderName: string | null = null) {
  return {
    id: row.id,
    kind: row.kind as ApprovalKind,
    status: row.status,
    requestedBy: row.requestedBy,
    requesterEmail: row.requesterEmail,
    requesterName: row.requesterName,
    payload: row.payload,
    summary: row.summary,
    decidedAt: row.decidedAt,
    decidedBy: row.decidedBy,
    deciderName,
    decisionNote: row.decisionNote,
    result: row.result,
    consumedAt: row.consumedAt,
    createdAt: row.createdAt,
  };
}

/** Tells the owner's screens and the requester's that something changed. */
async function announce(row: ApprovalRow): Promise<void> {
  const rooms = [feedRoom("audit.read")];
  if (row.requestedBy) rooms.push(`user:${row.requestedBy}`);
  await publishToMany(rooms, "approval.changed", { id: row.id, kind: row.kind, status: row.status });
}

/** The key that makes two requests "the same", so a double click files one. */

/**
 * Files a request for the owner. Nothing else happens.
 *
 * Asking again for exactly the same thing while it is still waiting returns
 * the waiting request rather than filing a second one.
 */
export async function requestApproval(
  requester: Requester,
  kind: ApprovalKind,
  payload: Record<string, unknown>,
  summary: Record<string, unknown>,
): Promise<ApprovalRow> {
  const row = await db.transaction(async (tx) => {
    if (kind === "invoice.create") {
      await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${String(payload.orderId)}, 31))`);
    }
    const [existing] = await tx
      .select()
      .from(approvalRequests)
      .where(
        and(
          eq(approvalRequests.kind, kind),
          eq(approvalRequests.status, "pending"),
          eq(approvalRequests.requestedBy, requester.id),
          eq(approvalRequests.payload, payload),
        ),
      )
      .limit(1);
    if (existing) return existing;

    if (kind === "invoice.create") {
      // Somebody else already asked for this order's invoice: one at a time.
      const [other] = await tx
        .select({ id: approvalRequests.id })
        .from(approvalRequests)
        .where(and(eq(approvalRequests.kind, kind), eq(approvalRequests.status, "pending"), sql`${approvalRequests.payload}->>'orderId' = ${String(payload.orderId)}`, sql`coalesce(${approvalRequests.payload}->>'amount', ${approvalRequests.summary}->>'amount') = ${String(payload.amount)}`))
        .limit(1);
      if (other) {
        throw AppError.conflict("CONFLICT", "An invoice for this order is already waiting for the owner's approval.");
      }
    }

    const [account] = await tx.select({ fullName: users.fullName }).from(users).where(eq(users.id, requester.id)).limit(1);

    const [created] = await tx
      .insert(approvalRequests)
      .values({
        kind,
        status: "pending",
        requestedBy: requester.id,
        requesterEmail: requester.email,
        requesterName: account?.fullName ?? null,
        payload,
        summary,
      })
      .returning();

    await recordAudit(
      {
        actor: { id: requester.id, email: requester.email },
        action: "approval.requested",
        entityType: "approval",
        entityId: created!.id,
        entityLabel: labelOf(created!),
        changes: { kind, ...summary },
        ipAddress: requester.ipAddress,
        requestId: requester.requestId,
      },
      tx,
    );

    return created!;
  });

  await announce(row);
  return row;
}

/** A short name for the request in the audit trail: the order, invoice or month it is about. */
function labelOf(row: ApprovalRow): string | null {
  const summary = row.summary as Record<string, unknown>;
  const pick = (key: string) => (typeof summary[key] === "string" && summary[key] ? (summary[key] as string) : null);
  return pick("invoiceNumber") ?? pick("orderReference") ?? pick("fileName") ?? pick("month") ?? pick("page") ?? pick("period") ?? null;
}

/** What approving one request does, inside the approval's transaction. */
async function carryOut(tx: Tx, row: ApprovalRow, context: ActorContext): Promise<{ result: Record<string, unknown>; after?: () => Promise<void> }> {
  const payload = row.payload as Record<string, unknown>;
  const requesterId = row.requestedBy;

  if (!requesterId) {
    throw AppError.unprocessable("The account that asked for this no longer exists.");
  }

  switch (row.kind as ApprovalKind) {
    case "invoice.create": {
      const orderId = String(payload.orderId);
      const [current] = await tx.select({ amount: schema.orders.totalGross }).from(schema.orders)
        .where(eq(schema.orders.id, orderId)).for("update");
      const requestedAmount = payload.amount ?? (row.summary as Record<string, unknown>).amount;
      if (!current || current.amount !== requestedAmount) {
        throw AppError.unprocessable("The order total changed after this request. Ask for a new approval.");
      }
      const invoice = await issueInvoice(orderId, requesterId, context, tx, payload.draft as InvoiceDraft | undefined);
      return { result: { invoiceId: invoice.id, invoiceNumber: invoice.number, totalGross: invoice.totalGross } };
    }
    case "invoice.status": {
      const change = payload.change as InvoiceStatusChange;
      const [before] = await tx.select({ status: schema.invoices.status }).from(schema.invoices).where(eq(schema.invoices.id, String(payload.invoiceId))).limit(1);
      const invoice = await changeInvoiceStatus(tx, String(payload.invoiceId), change, requesterId, context);
      return {
        result: { invoiceId: invoice.id, invoiceNumber: invoice.number, status: invoice.status },
        // Paid on approval: the receipt for the rest goes out after the commit.
        ...(before?.status !== "paid" && invoice.status === "paid" ? { after: () => sendInvoicePaidReceipt(invoice.id) } : {}),
        // Cancelled after it was sent: the cancellation invoice goes to the customer.
        ...(before?.status !== "cancelled" && invoice.details?.cancellation ? { after: () => sendCancellationInvoice(invoice.id) } : {}),
      };
    }
    case "payment.record": {
      const body = payload.payment as PaymentInput;
      const recorded = await recordPayment(tx, String(payload.orderId), body, requesterId, context);
      return {
        result: { paymentId: recorded.entry.id, paidAmount: recorded.paidAmount },
        // The receipt goes out after the commit, as for a payment entered directly.
        after: () => sendPaymentReceiptMail(recorded.order, { amount: body.amount, kind: body.kind, method: body.method ?? null }),
      };
    }
    case "export.datev":
    case "export.data":
    case "export.document":
      // An export runs when the employee downloads it; approving grants that once.
      return { result: { exportAllowed: true } };
    case "import.invoices": {
      // Checked again now: the orders may have changed while the file waited.
      // Any row that no longer works fails the whole import — none of it is kept.
      const rows = (payload.rows ?? []) as ImportRow[];
      const expected = Array.isArray(payload.expected) ? payload.expected as ImportApprovalRow[] : undefined;
      if (!expected) throw AppError.unprocessable("The import must be reviewed again before approval.");
      const outcome = await runInvoiceImport(tx, rows, requesterId, context, expected);
      await recordAudit(
        {
          actor: context.actor,
          action: "invoice.imported",
          entityType: "invoice_list",
          entityLabel: String(payload.fileName ?? ""),
          changes: {
            page: "invoices",
            format: "CSV",
            fileName: payload.fileName ?? null,
            rows: rows.length,
            invoices: outcome.done.map((item) => `${item.invoiceNumber} (${item.action})`),
            approvalId: context.approvalId ?? null,
            approvedBy: context.approvedBy ?? null,
          },
          ipAddress: context.ipAddress,
          requestId: context.requestId,
        },
        tx,
      );
      return { result: { imported: outcome.done.length, invoices: outcome.done.map((item) => item.invoiceNumber) } };
    }
  }

  throw AppError.unprocessable(`Unknown request kind "${row.kind}".`);
}

/**
 * The owner approves or rejects a pending request.
 *
 * Approving carries the action out in a savepoint: when the action itself
 * fails — the order was cancelled while the request waited, the invoice was
 * paid in the meantime — nothing of it is kept, the request is marked
 * "failed" with the reason, and the owner sees why.
 */
export async function decide(
  id: string,
  approve: boolean,
  note: string | undefined,
  owner: Requester,
): Promise<ApprovalRow> {
  let after: (() => Promise<void>) | undefined;

  const row = await db.transaction(async (tx) => {
    const [request] = await tx.select().from(approvalRequests).where(eq(approvalRequests.id, id)).for("update").limit(1);
    if (!request) throw AppError.notFound("Approval request");
    if (request.status !== "pending") {
      throw AppError.conflict("INVALID_STATE_TRANSITION", `This request was already ${request.status}.`);
    }

    const now = new Date();
    let status: "approved" | "rejected" | "failed" = approve ? "approved" : "rejected";
    let result: Record<string, unknown> | null = null;
    let decisionNote = note?.trim() || null;

    if (approve) {
      const context: ActorContext = {
        actor: { id: request.requestedBy ?? undefined, email: request.requesterEmail },
        ipAddress: owner.ipAddress,
        requestId: owner.requestId,
        approvalId: request.id,
        approvedBy: owner.email,
      };

      try {
        const outcome = await tx.transaction((savepoint) => carryOut(savepoint, request, context));
        result = outcome.result;
        after = outcome.after;
      } catch (error) {
        if (!(error instanceof AppError) || error.statusCode >= 500) throw error;
        status = "failed";
        decisionNote = error.message;
      }
    }

    const [updated] = await tx
      .update(approvalRequests)
      .set({ status, decidedBy: owner.id, decidedAt: now, decisionNote, result })
      .where(eq(approvalRequests.id, id))
      .returning();

    await recordAudit(
      {
        actor: { id: owner.id, email: owner.email },
        action: approve ? (status === "failed" ? "approval.failed" : "approval.approved") : "approval.rejected",
        entityType: "approval",
        entityId: id,
        entityLabel: labelOf(request),
        changes: {
          kind: request.kind,
          requester: request.requesterEmail,
          status: { from: "pending", to: status },
          ...(decisionNote ? { note: decisionNote } : {}),
          ...(result ? { result } : {}),
          ...(request.summary as Record<string, unknown>),
        },
        ipAddress: owner.ipAddress,
        requestId: owner.requestId,
      },
      tx,
    );

    return updated!;
  });

  if (after) {
    await after().catch((error: unknown) => logger.warn({ err: error, approval: id }, "Approved, but the follow-up email failed"));
  }
  await announce(row);
  return row;
}

/**
 * Uses an approved export once. The approval must be the caller's own, of
 * this kind, for exactly these parameters, and not used before; the update is
 * conditional, so two downloads racing for one approval cannot both succeed.
 */
export async function consumeExportApproval(
  approvalId: string,
  userId: string,
  kind: ExportKind,
  payload: Record<string, unknown>,
  executor: Tx | typeof db = db,
): Promise<ApprovalRow> {
  const [used] = await executor
    .update(approvalRequests)
    .set({ consumedAt: new Date() })
    .where(
      and(
        eq(approvalRequests.id, approvalId),
        eq(approvalRequests.requestedBy, userId),
        eq(approvalRequests.kind, kind),
        eq(approvalRequests.status, "approved"),
        eq(approvalRequests.payload, payload),
        isNull(approvalRequests.consumedAt),
      ),
    )
    .returning();

  if (!used) {
    throw new AppError(
      "APPROVAL_REQUIRED",
      403,
      "This export needs the owner's approval, and an approval can be used once. Ask for approval again.",
    );
  }

  if (executor === db) await announce(used);
  return used;
}

/** Requests, newest first: every request for the owner, one's own for everyone else. */
export async function listApprovals(options: { requesterId?: string | undefined; status?: string | undefined; limit: number }) {
  const decider = schema.users;
  const conditions: SQL[] = [];
  if (options.requesterId) conditions.push(eq(approvalRequests.requestedBy, options.requesterId));
  if (options.status) conditions.push(eq(approvalRequests.status, options.status));

  const rows = await db
    .select({ row: approvalRequests, deciderName: decider.fullName })
    .from(approvalRequests)
    .leftJoin(decider, eq(decider.id, approvalRequests.decidedBy))
    .where(conditions.length ? and(...conditions) : undefined)
    .orderBy(desc(approvalRequests.createdAt))
    .limit(options.limit);

  return rows.map(({ row, deciderName }) => presentApproval(row, deciderName));
}
