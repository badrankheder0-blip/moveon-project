import PDFDocument from "pdfkit";
import { afterEach, describe, expect, it, vi } from "vitest";

import { LOCALES, type Locale } from "../../../../../web/lib/i18n/config";
import { createTranslator, formatCalendarDate, formatCurrency } from "../../../../../web/lib/i18n/translate";
import ar from "../../../../../web/lib/i18n/messages/ar.json";
import de from "../../../../../web/lib/i18n/messages/de.json";
import en from "../../../../../web/lib/i18n/messages/en.json";
import tr from "../../../../../web/lib/i18n/messages/tr.json";
import { planCopy } from "../plan-copy.js";
import { planPdfSchema, renderPlanPdf, type PlanPdfInput } from "../plan-pdf.js";

const { where, companyDetails } = vi.hoisted(() => ({
  where: vi.fn(),
  companyDetails: vi.fn(async () => ({
    name: "QA Test Services",
    address: "QA Testweg 1, 00000 Teststadt",
    email: "qa@example.invalid",
    vatId: "QA-VAT",
    taxNumber: "QA-TAX",
  })),
}));
vi.mock("@mon/db", () => ({
  db: { select: () => ({ from: () => ({ where }) }) },
  schema: { quotes: { id: "id" } },
}));
vi.mock("../../sales-quotes/sales-quotes.service.js", () => ({ companyDetails }));
vi.mock("../../../lib/logger.js", () => ({ logger: { warn: vi.fn() } }));
vi.mock("qrcode", () => ({ default: {} }));

// Stored quotes, with one discount on the move and windows included in cleaning.
const moving = {
  id: "abcd0000-0000-4000-8000-000000000001", userId: "qa-owner",
  totalGross: "762.94", netAmount: "641.13", vatAmount: "121.81", vatRate: "19.00", depositAmount: "152.59",
  breakdown: { lines: [
    { key: "line.travel", params: { km: "42.6", rate: "1.90" }, amount: "80.94" },
    { key: "line.volume_estimated", params: { m3: "18", rate: "14.00" }, amount: "252.00" },
    { key: "line.crew", params: { movers: 3, hours: 5, rate: "32.00" }, amount: "480.00" },
    { key: "line.discount_code", params: { code: "EXAMPLE50" }, amount: "-50.00" },
  ] },
};
const cleaning = {
  id: "abcd1111-0000-4000-8000-000000000002", userId: null,
  totalGross: "343.00", netAmount: "288.24", vatAmount: "54.76", vatRate: "19.00", depositAmount: "68.60",
  breakdown: { lines: [
    { key: "line.cleaning_area", params: { sqm: 70, rate: "4.90" }, amount: "343.00" },
  ] },
};

const messages = { de, en, ar, tr };
type Scenario = "combined" | "cleaning" | "pending";
function request(locale: Locale, scenario: Scenario) {
  const t = createTranslator(locale, messages[locale]);
  const destination = "Zielweg 4, 50667 Köln";
  const date = (day: string, window: string) => formatCalendarDate(day, locale) + " · \u2066" + window + "\u2069";
  const move: PlanPdfInput["blocks"][number] = {
    title: t("plan.service.moving"), quoteId: moving.id,
    rows: [
      [t("plan.overview.from"), "Startweg 1, 40212 Düsseldorf"],
      [t("plan.overview.to"), destination],
      [t("plan.overview.access"), "A: " + t("plan.floor.ground") + " / B: " + t("plan.floor.ground")],
      [t("plan.overview.inventory"), t("plan.overview.byArea", { values: { area: 60, volume: 18 } })],
      [t("plan.overview.team"), t("plan.overview.movers", { count: 3 })],
      [t("plan.overview.moveDate"), date("2027-01-12", "10:00–12:00")],
    ],
  };
  const clean: PlanPdfInput["blocks"][number] = {
    title: t("plan.service.cleaning"), quoteId: cleaning.id,
    rows: [
      [t("plan.overview.location"), destination],
      [t("plan.overview.clean"), t("plan.cleaning.moveClean") + " + " + t("plan.cleaning.windows")],
      [t("plan.overview.scope"), t("plan.overview.floorArea", { values: { area: 70 } }) + " · 2 × " + t("plan.cleaning.window.standard")],
      [t("plan.overview.cleaningDate"), date("2027-01-11", "08:00–10:00")],
    ],
  };
  const pending: PlanPdfInput["blocks"][number] = {
    title: t("plan.service.renovation"),
    rows: [
      [t("plan.overview.location"), destination],
      [t("plan.overview.work"), t("plan.renovation.painting") + " · 70 m²"],
      [t("plan.overview.siteVisit"), date("2027-01-11", "08:00–10:00")],
      [t("plan.overview.quotation"), t("plan.overview.afterAssessment")],
    ],
    pending: [t("plan.review.pending.renovation")],
  };
  return planPdfSchema.parse({
    locale,
    customer: { name: locale === "ar" ? "عميل تجريبي QA" : "QA Test", email: "qa@example.invalid" },
    text: {
      title: "QA · " + t("plan.pdf.title"),
      intro: t("plan.pdf.intro"), number: t("plan.pdf.number"), date: t("plan.pdf.date"),
      customer: t("plan.pdf.customer"), price: t("plan.pdf.price"), total: t("plan.pdf.total"),
      beforeDiscount: t("plan.review.beforeDiscount"),
      discount: scenario === "combined" ? t("plan.review.discountFixed", { values: { code: "EXAMPLE50", service: move.title } }) : "",
      vatNote: t("plan.pdf.vatNote"), pendingNote: t("plan.pdf.pendingNote"),
      closing: t("plan.pdf.closing"), servicesTitle: t("plan.pdf.servicesTitle"),
    },
    blocks: scenario === "combined" ? [move, clean] : scenario === "cleaning" ? [clean] : [pending],
  });
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.clearAllMocks();
  vi.useRealTimers();
});

// Observe the actual PDFKit writes without replacing its layout, font embedding or stream.
async function render(locale: Locale, scenario: Scenario) {
  vi.setSystemTime(new Date("2026-12-21T12:00:00Z"));
  const write = vi.spyOn(PDFDocument.prototype, "text");
  const input = request(locale, scenario);
  const pdf = await renderPlanPdf(input, scenario === "combined" ? moving.userId : undefined);
  const source = pdf.toString("latin1");
  expect(source.startsWith("%PDF-")).toBe(true);
  expect(source.trimEnd().endsWith("%%EOF")).toBe(true);
  expect(source.match(/\/Type \/Page\b/g)?.length).toBe(scenario === "combined" ? 2 : 1);
  expect(source.includes("+DMSans-Regular")).toBe(true);
  if (locale === "ar") {
    expect(source.includes("+IBMPlexSansArabic-Regular")).toBe(true);
    expect(source.includes("+IBMPlexSansArabic-Bold")).toBe(true);
  }
  const lines = write.mock.calls.map(([text]) => String(text));
  expect(lines.some((line) => line.includes(messages[locale]["plan.pdf.title"]))).toBe(true);
  expect(lines).toContain(messages[locale]["plan.pdf.intro"]);
  expect(lines.join("\n")).not.toMatch(/\{\w+\}|\b(?:line|plan)\.\w+/);
  if (locale !== "de") {
    expect(lines.join("\n")).not.toMatch(/Nettopreis|MwSt\.|Anzahlung bei Buchung|Seite \d+ von|Umzugsteam|Umzugsreinigung/);
  }
  return lines;
}

describe.each(LOCALES)("planner PDF in %s", (locale) => {
  const money = (value: number) => formatCurrency(value, locale).replace(/[\u2066\u2069]/g, "");
  it("prints the stored breakdown and applies the discount once across both services", async () => {
    where.mockResolvedValueOnce([cleaning, moving]);
    const lines = await render(locale, "combined");
    expect(lines).toContain(messages[locale]["line.crew"]);
    expect(lines.join(" ")).not.toMatch(/[\u2066-\u2069]/);
    expect(lines).toContain(messages[locale]["line.cleaning_area"]);
    expect(lines).toContain(messages[locale]["plan.pdf.servicesTitle"]);
    for (const value of [80.94, 252, 480, 762.94, 641.13, 121.81, 152.59, 343, 288.24, 54.76, 68.60, 812.94, 1155.94, 1105.94]) {
      expect(lines).toContain(money(value));
    }
    const summary = lines.slice(lines.indexOf(messages[locale]["plan.pdf.servicesTitle"]));
    expect(summary.filter((line) => line === "−" + money(50))).toHaveLength(1);
    expect(summary.filter((line) => line === money(1105.94))).toHaveLength(1);
  });

  it("uses translated window labels, preserves numeric codes and hides missing placeholders", () => {
    const copy = planCopy(locale);
    expect(copy.line("line.windows_standard", { count: 2, rate: "7.40" }, "14.80").label)
      .toBe(messages[locale]["line.windows_standard"]);
    expect(copy.line("line.discount_code", { code: "001234" }, "-50").detail).toContain("001234");
    expect(copy.line("line.cleaning_area", {}, "343").detail).toBe("");
    expect(copy.line("line.unrecognised", {}, "10").label).toBe(messages[locale]["line.custom"]);
  });

  it("prints the guest cleaning quote with both included windows", async () => {
    where.mockResolvedValueOnce([cleaning]);
    const lines = await render(locale, "cleaning");
    expect(lines.join("\n")).toContain(messages[locale]["plan.cleaning.window.standard"]);
    expect(lines).toContain(money(343));
    expect(lines).not.toContain(money(762.94));
    expect(lines).not.toContain(messages[locale]["plan.review.beforeDiscount"]);
  });

  it("prints a pending service without looking up a quote or inventing a total", async () => {
    const lines = await render(locale, "pending");
    expect(where).not.toHaveBeenCalled();
    expect(lines).toContain(messages[locale]["plan.review.pending.renovation"]);
    expect(lines).toContain(messages[locale]["plan.pdf.pendingNote"]);
    expect(lines).not.toContain(messages[locale]["plan.pdf.servicesTitle"]);
    expect(lines.join("\n")).not.toContain("€");
  });
});

it("ignores client amounts and leaves pending work out of a mixed plan total", async () => {
  const clean = request("en", "cleaning");
  const pending = request("en", "pending");
  const mixed = planPdfSchema.parse({
    ...clean,
    blocks: [{ ...clean.blocks[0], totalGross: "900.00" }, ...pending.blocks],
  });
  where.mockResolvedValueOnce([cleaning]);
  const write = vi.spyOn(PDFDocument.prototype, "text");
  await renderPlanPdf(mixed, undefined);
  const lines = write.mock.calls.map(([text]) => String(text));
  expect(lines).toContain(en["plan.review.pending.renovation"]);
  expect(lines).toContain(en["plan.pdf.pendingNote"]);
  expect(lines.slice(lines.indexOf(en["plan.pdf.servicesTitle"]))).toContain("€343.00");
  expect(lines).not.toContain("€900.00");
});

it("rejects unsupported locales", () => {
  expect(planPdfSchema.safeParse({ ...request("ar", "cleaning"), locale: "xx" }).success).toBe(false);
});

it.each([undefined, "qa-someone-else"])("refuses an owned quote for %s before printing", async (userId) => {
  where.mockResolvedValueOnce([moving, cleaning]);
  await expect(renderPlanPdf(request("ar", "combined"), userId)).rejects.toMatchObject({ statusCode: 404, code: "NOT_FOUND" });
  expect(companyDetails).not.toHaveBeenCalled();
});

it("refuses a partially missing quote set", async () => {
  where.mockResolvedValueOnce([cleaning]);
  await expect(renderPlanPdf(request("ar", "combined"), moving.userId)).rejects.toMatchObject({ statusCode: 404, code: "NOT_FOUND" });
  expect(companyDetails).not.toHaveBeenCalled();
});
