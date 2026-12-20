import type { Locale } from "@mon/core";
import type { db, schema } from "@mon/db";

import { logger } from "../../lib/logger.js";
import { companyDetails } from "../sales-quotes/sales-quotes.service.js";

type Order = typeof schema.orders.$inferSelect;
type Reader = typeof db;

/**
 * How the customer said they would pay: the office's own answer on the order
 * (Booking answers → Payment method) when set, else the planner's
 * "Zahlungswunsch" line in the notes. Null when nobody said.
 */
export function paymentPreference(order: Pick<Order, "answers" | "notes">): string | null {
  const answered = order.answers?.["pay.method"]?.value?.trim();
  if (answered) return answered;
  const wish = order.notes?.match(/^Zahlungswunsch: (.+)$/m)?.[1]?.trim();
  const fromPlanner: Record<string, string> = { Überweisung: "bank", Karte: "card", PayPal: "paypal", "bar bei Abschluss": "cash", "Online-Zahlung": "online" };
  if (!wish) return null;
  // "Online-Zahlung (PayPal)" and the like: every method paid through Stripe.
  if (wish.startsWith("Online-Zahlung")) return "online";
  return fromPlanner[wish] ?? null;
}

/** The Stripe Checkout payment method types for the method the customer chose in the planner. */
const STRIPE_TYPES: Record<string, string[]> = {
  Karte: ["card"],
  // Apple and Google Pay are offered by Stripe inside the card method, on devices that have them.
  "Apple Pay": ["card"],
  "Google Pay": ["card"],
  PayPal: ["paypal"],
  "SEPA-Lastschrift": ["sepa_debit"],
  Klarna: ["klarna"],
};

/** The chosen online method's Stripe types, or null for "whatever the Stripe account offers". */
export function onlineMethodTypes(order: Pick<Order, "notes">): string[] | null {
  const method = order.notes?.match(/^Zahlungswunsch: Online-Zahlung \((.+)\)$/m)?.[1]?.trim();
  return method ? STRIPE_TYPES[method] ?? null : null;
}

/** Bank details are sent to whoever pays by transfer, or has not said how. */
const PAYS_BY_TRANSFER = new Set(["bank", "bank_transfer", "invoice"]);

const COPY: Record<Locale, { intro: string; holder: string; bank: string; reference: string }> = {
  de: { intro: "Bitte überweisen Sie den Betrag auf folgendes Konto:", holder: "Empfänger", bank: "Bank", reference: "Verwendungszweck" },
  en: { intro: "Please transfer the amount to this account:", holder: "Account holder", bank: "Bank", reference: "Reference" },
  ar: { intro: "يُرجى تحويل المبلغ إلى الحساب التالي:", holder: "اسم المستفيد", bank: "البنك", reference: "مرجع التحويل" },
  tr: { intro: "Lütfen tutarı aşağıdaki hesaba havale edin:", holder: "Alıcı", bank: "Banka", reference: "Açıklama" },
};

export interface BankDetails {
  intro: string;
  lines: string[];
}

/** The company's account to pay a booking into, as data: each screen labels it in its own language. */
export interface BankAccount {
  holder: string;
  iban: string;
  bic: string | null;
  bank: string | null;
  /** What to quote with the transfer: the booking number. */
  reference: string;
}

/**
 * The account for a booking, or null for a customer paying cash (or by a
 * method this office settles elsewhere), and when no IBAN is set under
 * Settings → Invoices, which is logged so the office notices.
 */
export async function bankAccountFor(order: Pick<Order, "answers" | "notes" | "reference">, reader?: Reader): Promise<BankAccount | null> {
  const preference = paymentPreference(order);
  if (preference !== null && !PAYS_BY_TRANSFER.has(preference)) return null;

  const company = await companyDetails(reader);
  if (!company.iban) {
    logger.warn({ reference: order.reference }, "No IBAN under Settings: bank details cannot be shown");
    return null;
  }
  return {
    holder: [company.name, company.legalForm].filter(Boolean).join(" "),
    iban: company.iban,
    bic: company.bic || null,
    bank: company.bank || null,
    reference: order.reference,
  };
}

/**
 * The same account in the customer's language, as lines for an email, with
 * the booking reference to quote. The booking page promises the IBAN with
 * the confirmation; this is what keeps that promise.
 */
export async function bankDetailsFor(
  order: Pick<Order, "answers" | "notes" | "reference">,
  locale: Locale,
  reader?: Reader,
): Promise<BankDetails | null> {
  const account = await bankAccountFor(order, reader);
  if (!account) return null;
  const copy = COPY[locale];
  return {
    intro: copy.intro,
    lines: [
      `${copy.holder}: ${account.holder}`,
      `IBAN: ${account.iban}`,
      ...(account.bic ? [`BIC: ${account.bic}`] : []),
      ...(account.bank ? [`${copy.bank}: ${account.bank}`] : []),
      `${copy.reference}: ${account.reference}`,
    ],
  };
}

/** The same, as one block of plain text for the office's own message templates. */
export function bankDetailsText(details: BankDetails | null): string {
  return details ? [details.intro, ...details.lines].join("\n") : "";
}
