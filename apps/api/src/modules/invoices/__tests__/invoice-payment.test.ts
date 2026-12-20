import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderInvoicePdf } from "../invoice-documents.js";
import type { InvoiceRow } from "../invoices.service.js";

const kit = vi.hoisted(() => ({
  letterhead: vi.fn(), addressBlock: vi.fn(), title: vi.fn(), table: vi.fn(), totals: vi.fn(),
  payment: vi.fn(), paragraph: vi.fn(), callout: vi.fn(), end: vi.fn(),
}));
vi.mock("../../../lib/pdf-kit.js", () => ({ createKitDocument: async () => kit }));
vi.mock("../../../lib/excel-kit.js", () => ({}));

const invoice = {
  status: "sent", number: "QA-TEST", dueDate: "2027-01-03", customer: { name: "Test" },
  seller: { name: "Test", iban: "TEST" }, lines: [], netAmount: "300.00", vatAmount: "57.00",
  totalGross: "357.00", vatRate: "19.00",
} as unknown as InvoiceRow;

const render = (outstanding: string, overrides: Partial<InvoiceRow> = {}) =>
  renderInvoicePdf({ invoice: { ...invoice, ...overrides }, orderReference: null, outstanding });

describe("invoice PDF payment instructions", () => {
  beforeEach(() => { vi.clearAllMocks(); });

  it("keeps invoice totals and uses the balance for the transfer and GiroCode", async () => {
    await render("285.60");
    expect(kit.totals).toHaveBeenCalledWith(expect.arrayContaining([
      expect.objectContaining({ label: "Rechnungsbetrag", value: "357,00 €" }),
      expect.objectContaining({ label: "Bereits gezahlt", value: "71,40 €" }),
      expect.objectContaining({ label: "Restbetrag", value: "285,60 €" }),
    ]));
    expect(kit.payment).toHaveBeenCalledWith(expect.objectContaining({ amount: 285.6, reference: "QA-TEST", intro: expect.stringContaining("285,60 €") }));
  });

  it("uses the balance in the fallback paragraph without an IBAN", async () => {
    await render("285.60", { seller: { name: "Test" } as InvoiceRow["seller"] });
    expect(kit.paragraph).toHaveBeenCalledWith(expect.stringContaining("Restbetrag von 285,60 €"));
    expect(kit.payment).not.toHaveBeenCalled();
  });

  it.each([["357.00", 357], ["0.01", 0.01]] as const)("requests exactly %s", async (due, amount) => {
    await render(due);
    expect(kit.payment).toHaveBeenCalledWith(expect.objectContaining({ amount }));
  });

  it.each(["sent", "paid", "cancelled"] as const)("never asks for a transfer on a zero balance (%s)", async (status) => {
    await render("0.00", { status });
    expect(kit.payment).not.toHaveBeenCalled();
  });

  it.each(["-0.01", "357.01", "invalid"])("rejects an invalid balance (%s)", async (due) => {
    await expect(render(due)).rejects.toThrow("Invalid invoice balance");
  });
});
