import { db } from "@mon/db";
import { Router } from "express";
import { z } from "zod";

import { AppError } from "../../lib/errors.js";
import { asyncHandler } from "../../middleware/error-handler.js";
import { requireAuth } from "../../middleware/require-auth.js";
import { requestCan } from "../../middleware/require-permission.js";
import { validate, validatedParams, validatedQuery } from "../../middleware/validate.js";
import { consumeExportApproval, ownerApprovalRequired } from "../approvals/approvals.service.js";
import { recordAudit } from "../audit/audit.service.js";
import { documentParams, exportDocumentPdf, resolveExportDocument } from "./documents.js";
import { DATASETS, DATASET_KEYS, EXPORT_MAX_ROWS, isDatasetKey, normaliseFilters, type DatasetKey, type Lang } from "./datasets.js";
import { renderTablePdf } from "./table-pdf.js";
import { renderTableXlsx } from "./workbook.js";

/**
 * Exporting any table of the dashboard (Excel / PDF).
 *
 *   GET /api/exports/:dataset?format=excel|pdf&filters=<JSON>&lang=de&approvalId=…
 *
 * The caller needs the capability of the page the table is on. Anyone but the
 * owner also needs an approved, unused request for exactly this table, these
 * filters and this format (POST /api/approvals/exports): every export waits
 * for the owner. Each export is written to the audit trail with the page, the
 * filters, the format and how many rows left, at the moment it happens.
 *
 * The answer includes the rows, their columns and the Excel workbook when requested.
 */
export const exportsRouter: Router = Router();

exportsRouter.use(requireAuth);

const params = z.object({ dataset: z.enum(DATASET_KEYS as [DatasetKey, ...DatasetKey[]]) });

const query = z.object({
  format: z.enum(["excel", "pdf"]),
  /** The page's filters as JSON, exactly as they were approved. */
  filters: z.string().max(4000).default("{}"),
  lang: z.enum(["de", "en", "ar", "tr"]).default("de"),
  title: z.string().trim().max(200).optional(),
  approvalId: z.string().uuid().optional(),
});

/** Parses the filters a request carries, or refuses them. */
export function filtersFrom(dataset: DatasetKey, raw: unknown): Record<string, unknown> {
  let value: unknown = raw;
  if (typeof raw === "string") {
    try {
      value = JSON.parse(raw);
    } catch {
      throw AppError.badRequest("`filters` must be JSON.");
    }
  }
  const filters = normaliseFilters(dataset, value);
  if (!filters) throw AppError.badRequest("These filters are not valid for this table.");
  return filters;
}

/** What an approval for one export is for: the table, the filters, the format. */
export function exportPayload(dataset: DatasetKey, format: "excel" | "pdf", filters: Record<string, unknown>) {
  return { dataset, format, filters };
}

exportsRouter.get(
  "/documents/:document/:id",
  validate({ params: documentParams, query: z.object({ approvalId: z.string().uuid().optional() }) }),
  asyncHandler(async (req, res) => {
    const params = validatedParams<z.infer<typeof documentParams>>(req);
    const { approvalId } = validatedQuery<{ approvalId?: string }>(req);
    const document = await resolveExportDocument(req, params);

    const needsApproval = await ownerApprovalRequired(req.user!.id);
    if (needsApproval && !approvalId) throw new AppError("APPROVAL_REQUIRED", 403, "Ask the owner to approve this PDF first.");
    // Drawn before the approval is used up, so a failure leaves it usable.
    const pdf = await exportDocumentPdf(params);

    await db.transaction(async (tx) => {
      if (needsApproval && approvalId) {
        await consumeExportApproval(approvalId, req.user!.id, "export.document", document.payload, tx);
      }
      await recordAudit({
        actor: { id: req.user!.id, email: req.user!.email },
        action: "document.exported",
        entityType: document.entityType,
        entityId: params.id,
        entityLabel: document.reference,
        changes: { page: document.page, format: "PDF", filters: { id: params.id }, ...(approvalId ? { approvalId } : {}) },
        ipAddress: req.ip,
        requestId: req.requestId,
      }, tx);
    });

    if (!pdf) {
      res.set("Cache-Control", "no-store").json({ allowed: true });
      return;
    }
    res
      .set({
        "Content-Type": "application/pdf",
        "Content-Disposition": `inline; filename*=UTF-8''${encodeURIComponent(pdf.filename)}`,
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
      })
      .send(pdf.data);
  }),
);

exportsRouter.get(
  "/:dataset",
  validate({ params, query }),
  asyncHandler(async (req, res) => {
    const { dataset } = validatedParams<z.infer<typeof params>>(req);
    const { format, filters: rawFilters, lang, title, approvalId } = validatedQuery<z.infer<typeof query>>(req);
    if (!isDatasetKey(dataset)) throw AppError.notFound("Export");

    const definition = DATASETS[dataset];
    if (!(await requestCan(req, definition.permission))) throw AppError.insufficientRole(definition.permission);

    const filters = filtersFrom(dataset, rawFilters);

    const needsApproval = await ownerApprovalRequired(req.user!.id);
    if (needsApproval && !approvalId) throw new AppError("APPROVAL_REQUIRED", 403, "This export needs the owner's approval. Ask for it first.");

    const all = await definition.rows(filters, lang as Lang);
    const truncated = all.length > EXPORT_MAX_ROWS;
    const rows = truncated ? all.slice(0, EXPORT_MAX_ROWS) : all;
    const columns = definition.columns.map((column) => ({ key: column.key, label: column.label[lang], type: column.type ?? "text" as const }));
    const heading = title || { de: "Datenexport", en: "Data export", ar: "تصدير البيانات", tr: "Veri dışa aktarma" }[lang];
    // Both files come from the shared templates: lib/excel-kit.ts and lib/pdf-kit.ts.
    const xlsx = format === "excel" ? await renderTableXlsx({ title: heading, lang, columns, rows, totals: dataset === "invoices" }) : null;
    const pdf = format === "pdf" ? await renderTablePdf({ title: heading, lang, columns, rows, totals: dataset === "invoices" }) : null;

    await db.transaction(async (tx) => {
      if (needsApproval && approvalId) {
        await consumeExportApproval(approvalId, req.user!.id, "export.data", exportPayload(dataset, format, filters), tx);
      }
      await recordAudit({
      actor: { id: req.user!.id, email: req.user!.email },
      action: "data.exported",
      entityType: "export",
      entityLabel: definition.page,
      changes: {
        page: definition.page,
        format,
        filters,
        rows: rows.length,
        ...(truncated ? { truncated: true } : {}),
        ...(approvalId ? { approvalId } : {}),
      },
      ipAddress: req.ip,
      requestId: req.requestId,
      }, tx);
    });

    res.set("Cache-Control", "no-store").json({
      dataset,
      page: definition.page,
      columns,
      rows,
      truncated,
      ...(xlsx ? { xlsx: xlsx.toString("base64") } : {}),
      ...(pdf ? { pdf: pdf.toString("base64") } : {}),
    });
  }),
);
