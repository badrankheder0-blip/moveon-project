import { describe, expect, it } from "vitest";

import { insurance } from "../index.js";

const { assess, emptyLists, formatEuro, isValidIban, parseDateDE, parseEuro, parseDecimal, claimsSummary } = insurance;

type Answers = insurance.Answers;

function state(answers: Answers, lists: Partial<insurance.Lists> = {}, files: insurance.FileMark[] = []): insurance.ApplicationState {
  return { answers, lists: { ...emptyLists(), ...lists }, files };
}

const issuesFor = (answers: Answers, field: string, lists: Partial<insurance.Lists> = {}) => assess(state(answers, lists)).issues.filter((issue) => issue.field === field);

describe("insurance formats", () => {
  it("checks IBANs with the mod-97 rule", () => {
    expect(isValidIban("DE89 3704 0044 0532 0130 00")).toBe(true);
    expect(isValidIban("DE89 3704 0044 0532 0130 01")).toBe(false);
    expect(isValidIban("DE89")).toBe(false);
  });

  it("reads German and plain euro amounts", () => {
    expect(parseEuro("1.234,56")).toBe("1234.56");
    expect(parseEuro("1234")).toBe("1234.00");
    expect(parseEuro("1.234")).toBe("1234.00");
    expect(parseEuro("12,5 €")).toBe("12.50");
    expect(parseEuro("")).toBe("");
    expect(parseEuro("abc")).toBeNull();
    expect(formatEuro("1234.5").replace(/\s/g, " ")).toBe("1.234,50 €");
  });

  it("reads dd.mm.yyyy dates and refuses impossible ones", () => {
    expect(parseDateDE("9.12.2026")).toBe("2026-12-09");
    expect(parseDateDE("31.02.2026")).toBeNull();
    expect(parseDecimal("12,5")).toBe("12.5");
  });
});

describe("insurance sections and requirements", () => {
  it("asks for the insurance types first and hides product sections", () => {
    const result = assess(state({}));
    expect(result.sections["00"].missing).toBe(1);
    expect(result.sections["04"].visible).toBe(false);
    expect(result.sections["10"].visible).toBe(true);
  });

  it("shows section 04 and requires liability-tagged fields only with liability", () => {
    expect(issuesFor({ products: ["vehicles"] }, "owners_count")).toHaveLength(0);
    expect(issuesFor({ products: ["liability"] }, "owners_count")[0]?.code).toBe("required");
    expect(assess(state({ products: ["liability"] })).sections["04"].visible).toBe(true);
  });

  it("opens the warehouse section from moving with storage", () => {
    const moving = { products: ["moving"], has_storage: { answer: "yes" } };
    expect(assess(state(moving)).sections["07"].visible).toBe(true);
    expect(assess(state({ products: ["moving"], has_storage: { answer: "no" } })).sections["07"].visible).toBe(false);
  });

  it("requires the existing policy number only for amendments and replacements", () => {
    expect(issuesFor({ application_type: "new" }, "existing_policy_no")).toHaveLength(0);
    expect(issuesFor({ application_type: "amendment" }, "existing_policy_no")[0]?.code).toBe("required");
  });

  it("checks percentage groups add up to 100", () => {
    const base = { services: ["regular_cleaning", "renovation"] };
    expect(issuesFor({ ...base, services_revenue_share: { regular_cleaning: "50", renovation: "40" } }, "services_revenue_share").map((issue) => issue.code)).toEqual(["total"]);
    expect(issuesFor({ ...base, services_revenue_share: { regular_cleaning: "50", renovation: "50" } }, "services_revenue_share")).toHaveLength(0);
  });

  it("requires yes/no details only after a yes", () => {
    expect(issuesFor({ products: ["liability"], pfas: { answer: "no" } }, "pfas")).toHaveLength(0);
    expect(issuesFor({ products: ["liability"], pfas: { answer: "yes" } }, "pfas")[0]?.part).toBe("details");
  });

  it("needs a branch row once branches exist", () => {
    expect(issuesFor({ has_branches: { answer: "yes" } }, "branches")[0]?.code).toBe("rows");
    const row = { id: "00000000-0000-4000-8000-000000000001", data: { name: "Köln", address: "Ring 1", revenue: "1000.00", activity: "Umzug", insure_together: { answer: "yes" } } };
    expect(issuesFor({ has_branches: { answer: "yes" } }, "branches", { branches: [row] })).toHaveLength(0);
  });

  it("keeps one prior-insurance row per chosen insurance type", () => {
    const issues = issuesFor({ products: ["liability", "vehicles"] }, "exists");
    expect(issues).toHaveLength(2);
    expect(issues.every((issue) => issue.list === "prior_insurance")).toBe(true);
  });

  it("asks for IBAN and BIC only with a direct debit", () => {
    expect(issuesFor({ sepa_type: "invoice" }, "iban")).toHaveLength(0);
    expect(issuesFor({ sepa_type: "recurring" }, "iban")[0]?.code).toBe("required");
    expect(issuesFor({ sepa_type: "recurring", iban: "DE00 1234" }, "iban")[0]?.code).toBe("format");
  });

  it("needs the drawn signature as a file", () => {
    const signed = { signature: { place: "Köln", date: "2026-12-09" } };
    expect(assess(state(signed)).issues.filter((issue) => issue.field === "signature").map((issue) => issue.part)).toEqual(["drawn"]);
    expect(assess(state(signed, {}, [{ field: "signature.drawn", row: null }])).issues.filter((issue) => issue.field === "signature")).toHaveLength(0);
  });

  it("sums claims per year", () => {
    const rows = [
      { id: "a", data: { year: "2025", paid: "100.00", reserve: "50.00" } },
      { id: "b", data: { year: "2025", paid: "20.00" } },
      { id: "c", data: { year: "2023", paid: "5.00" } },
    ];
    expect(claimsSummary(rows)).toEqual([
      { year: "2025", count: 2, paid: 120, reserve: 50 },
      { year: "2023", count: 1, paid: 5, reserve: 0 },
    ]);
  });
});
