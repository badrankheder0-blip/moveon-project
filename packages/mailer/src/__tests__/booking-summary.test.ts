import { describe, expect, it } from "vitest";

import { renderTemplate } from "../templates/registry.js";

const summary = {
  reference: "SB-2026-000004",
  name: "Tarek",
  services: [
    { service: "cleaning" as const, reference: "UP-2026-000368", date: "2026-12-29", time: "08:00:00", totalGross: "294.00" },
    { service: "disposal" as const, reference: "UP-2026-000369", date: "2026-12-30", time: "10:00:00", totalGross: "99.00" },
  ],
  totalGross: "393.00",
  depositAmount: "78.60",
  bank: { intro: "Bitte überweisen Sie den Betrag auf folgendes Konto:", lines: ["IBAN: DE89 3704 0044 0532 0130 00", "Verwendungszweck: SB-2026-000004"] },
};

describe("booking overview email", () => {
  it.each(["de", "en", "ar", "tr"] as const)("lists every service and one deposit in %s", (locale) => {
    const mail = renderTemplate("booking-summary", summary, locale);
    expect(mail.subject).toContain("SB-2026-000004");
    expect(mail.text).toContain("UP-2026-000368");
    expect(mail.text).toContain("UP-2026-000369");
    expect(mail.text).toContain("SB-2026-000004");
  });

  it("asks for one transfer under the booking's reference", () => {
    const mail = renderTemplate("booking-summary", summary, "de");
    expect(mail.text).toContain("einzigen Zahlung");
    expect(mail.text).toContain("Verwendungszweck: SB-2026-000004");
  });

  it("thanks instead of asking once the deposit is paid", () => {
    const mail = renderTemplate("booking-summary", { ...summary, paidAmount: "78.60" }, "de");
    expect(mail.text).toContain("bereits vollständig bezahlt");
    expect(mail.text).not.toContain("IBAN");
  });

  it("each service's own email points to the overview instead of its own deposit", () => {
    const mail = renderTemplate("order-status", { stage: "booked", reference: "UP-2026-000368", totalGross: "294.00", depositAmount: "58.80", bundle: { reference: "SB-2026-000004" }, bank: summary.bank }, "de");
    expect(mail.text).toContain("Teil Ihrer Buchung SB-2026-000004");
    expect(mail.text).not.toContain("Anzahlung: ");
    expect(mail.text).not.toContain("IBAN");
  });
});
