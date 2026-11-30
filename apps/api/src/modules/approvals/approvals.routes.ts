import { isStaffRole } from "@mon/core";
import { Router, type Request } from "express";
import { z } from "zod";

import { AppError } from "../../lib/errors.js";
import { asyncHandler } from "../../middleware/error-handler.js";
import { requireAuth } from "../../middleware/require-auth.js";
import { requestCan } from "../../middleware/require-permission.js";
import { validate, validatedParams, validatedQuery } from "../../middleware/validate.js";
import { DATASETS, DATASET_KEYS, type DatasetKey } from "../exports/datasets.js";
import { exportPayload, filtersFrom } from "../exports/exports.routes.js";
import { documentParams, resolveExportDocument } from "../exports/documents.js";
import {
  decide,
  ownerApprovalRequired,
  isOwner,
  listApprovals,
  presentApproval,
  requestApproval,
  type Requester,
} from "./approvals.service.js";

/**
 * The owner's approval queue, and each employee's own requests.
 *
 * Reading: the owner sees every request; anyone else who works with money
 * sees only their own (status, and the reason when rejected). Deciding is the
 * owner's alone — checked against the database on every call, never taken
 * from the token.
 */
export const approvalsRouter: Router = Router();

// Every staff account may ask (every export and import waits for the owner,
// whatever the page) and see its own requests; customers may not.
approvalsRouter.use(requireAuth, (req, _res, next) => {
  next(req.verifiedRole && isStaffRole(req.verifiedRole) ? undefined : AppError.forbidden());
});

export const requesterOf = (req: Request): Requester => ({
  id: req.user!.id,
  email: req.user!.email,
  ipAddress: req.ip,
  requestId: req.requestId,
});

/** Whether the caller's invoice and report actions wait for the owner. */
approvalsRouter.get(
  "/policy",
  asyncHandler(async (req, res) => {
    const owner = await isOwner(req.user!.id);
    res.json({ owner, invoices: !owner, exports: !owner });
  }),
);

const listQuery = z.object({
  scope: z.enum(["mine", "all"]).default("mine"),
  status: z.enum(["pending", "approved", "rejected", "failed"]).optional(),
  limit: z.coerce.number().int().min(1).max(200).default(100),
});

approvalsRouter.get(
  "/",
  validate({ query: listQuery }),
  asyncHandler(async (req, res) => {
    const query = validatedQuery<z.infer<typeof listQuery>>(req);
    const owner = await isOwner(req.user!.id);
    if (query.scope === "all" && !owner) throw AppError.forbidden("Only the owner sees every approval request.");

    const items = await listApprovals({
      requesterId: query.scope === "all" ? undefined : req.user!.id,
      status: query.status,
      limit: query.limit,
    });
    res.json({ items, owner });
  }),
);

const decisionBody = z.object({
  /** The owner's reason, shown to the employee. Optional. */
  note: z.string().trim().max(500).optional(),
});

const idParams = z.object({ id: z.string().uuid() });

for (const decision of ["approve", "reject"] as const) {
  approvalsRouter.post(
    `/:id/${decision}`,
    validate({ params: idParams, body: decisionBody }),
    asyncHandler(async (req, res) => {
      if (!(await isOwner(req.user!.id))) {
        throw AppError.forbidden("Only the owner can approve or reject requests.");
      }
      const { id } = validatedParams<z.infer<typeof idParams>>(req);
      const row = await decide(id, decision === "approve", (req.body as z.infer<typeof decisionBody>).note, requesterOf(req));
      res.json({ approval: presentApproval(row) });
    }),
  );
}

/** DATEV parameters exactly as the export route takes them; the approval is for these. */
export const datevParams = z.object({
  month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, "Expected a month as YYYY-MM."),
  revenueAccount: z.string().regex(/^\d{4,8}$/).optional(),
  consultant: z.string().regex(/^\d{1,7}$/).optional(),
  client: z.string().regex(/^\d{1,5}$/).optional(),
});

/** The stored form of DATEV parameters: no absent keys, so equal requests compare equal. */
export function datevPayload(params: z.infer<typeof datevParams>): Record<string, string> {
  return Object.fromEntries(Object.entries(params).filter(([, value]) => value !== undefined)) as Record<string, string>;
}

const exportBody = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("export.datev"), params: datevParams }),
  z.object({ kind: z.literal("export.document"), params: documentParams }),
  z.object({
    kind: z.literal("export.data"),
    params: z.object({
      dataset: z.enum(DATASET_KEYS as [DatasetKey, ...DatasetKey[]]),
      format: z.enum(["excel", "pdf"]),
      filters: z.record(z.unknown()).default({}),
    }),
  }),
]);

/**
 * Asks the owner for one export. Answers 200 `{ required: false }` for the
 * owner, who exports without asking; for anyone else files the request and
 * answers 202 with it — every export waits for the owner. The caller must be
 * allowed to see the table in the first place.
 */
approvalsRouter.post(
  "/exports",
  validate({ body: exportBody }),
  asyncHandler(async (req, res) => {
    const body = req.body as z.infer<typeof exportBody>;

    if (body.kind === "export.datev") {
      if (!(await requestCan(req, "payments.read"))) throw AppError.insufficientRole("payments.read");
      if (!(await ownerApprovalRequired(req.user!.id))) {
        res.json({ required: false });
        return;
      }
      const approval = await requestApproval(requesterOf(req), "export.datev", datevPayload(body.params), {
        month: body.params.month,
        page: "invoices",
        format: "DATEV (CSV)",
      });
      res.status(202).json({ required: true, approval: presentApproval(approval) });
      return;
    }

    if (body.kind === "export.document") {
      const document = await resolveExportDocument(req, body.params);
      if (!(await ownerApprovalRequired(req.user!.id))) {
        res.json({ required: false });
        return;
      }
      const approval = await requestApproval(requesterOf(req), "export.document", document.payload, {
        page: document.page,
        reference: document.reference,
        format: "PDF",
        filters: { id: body.params.id },
      });
      res.status(202).json({ required: true, approval: presentApproval(approval) });
      return;
    }

    const { dataset, format } = body.params;
    const definition = DATASETS[dataset];
    if (!(await requestCan(req, definition.permission))) throw AppError.insufficientRole(definition.permission);
    const filters = filtersFrom(dataset, body.params.filters);

    if (!(await ownerApprovalRequired(req.user!.id))) {
      res.json({ required: false });
      return;
    }

    const approval = await requestApproval(requesterOf(req), "export.data", exportPayload(dataset, format, filters), {
      page: definition.page,
      dataset,
      format: format === "excel" ? "Excel (CSV)" : "PDF",
      filters,
    });
    res.status(202).json({ required: true, approval: presentApproval(approval) });
  }),
);
