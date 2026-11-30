/**
 * The kinds of action the audit trail is filtered by.
 *
 * An entry's action is a dotted key ("order.updated", "invoice.paid",
 * "data.exported", "invoice.imported"); its kind is read off that key, here,
 * once — the API filters by the same rules (`KIND_MATCH` in the audit routes)
 * and the dashboard labels by them, so the two cannot disagree.
 */

export const AUDIT_KINDS = ["create", "update", "delete", "payment", "export", "import", "approval"] as const;

export type AuditKind = (typeof AUDIT_KINDS)[number];

/** Actions that move money although their key does not start with "payment.". */
export const PAYMENT_ACTIONS = ["invoice.paid", "invoice.payment_undone"] as const;

export function isAuditKind(value: unknown): value is AuditKind {
  return typeof value === "string" && (AUDIT_KINDS as readonly string[]).includes(value);
}

/** The kind of one action key. Checked in this order; anything else is an update. */
export function auditKindOf(action: string): AuditKind {
  if (action.startsWith("approval.")) return "approval";
  if (action.includes("export")) return "export";
  if (action.includes("import")) return "import";
  if (action.startsWith("payment.") || (PAYMENT_ACTIONS as readonly string[]).includes(action)) return "payment";
  if (action.endsWith(".deleted")) return "delete";
  if (action.endsWith(".created")) return "create";
  return "update";
}
