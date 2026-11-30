import { describe, expect, it } from "vitest";

import { auditKindOf, isAuditKind } from "../audit.js";

describe("auditKindOf", () => {
  it("reads creates, updates and deletes off the key", () => {
    expect(auditKindOf("order.created")).toBe("create");
    expect(auditKindOf("user.created")).toBe("create");
    expect(auditKindOf("order.updated")).toBe("update");
    expect(auditKindOf("order.status_changed")).toBe("update");
    expect(auditKindOf("user.deleted")).toBe("delete");
  });

  it("puts money movements under payment", () => {
    expect(auditKindOf("payment.recorded")).toBe("payment");
    expect(auditKindOf("invoice.paid")).toBe("payment");
    expect(auditKindOf("invoice.payment_undone")).toBe("payment");
  });

  it("puts every export under export", () => {
    expect(auditKindOf("invoice.datev_exported")).toBe("export");
    expect(auditKindOf("order.exported")).toBe("export");
    expect(auditKindOf("report.exported")).toBe("export");
  });

  it("puts imports under import", () => {
    expect(auditKindOf("invoice.imported")).toBe("import");
    expect(auditKindOf("data.exported")).toBe("export");
  });

  it("keeps the owner's decisions apart", () => {
    expect(auditKindOf("approval.requested")).toBe("approval");
    expect(auditKindOf("approval.approved")).toBe("approval");
    expect(auditKindOf("approval.rejected")).toBe("approval");
  });

  it("recognises its own kinds only", () => {
    expect(isAuditKind("export")).toBe(true);
    expect(isAuditKind("view")).toBe(false);
  });
});
