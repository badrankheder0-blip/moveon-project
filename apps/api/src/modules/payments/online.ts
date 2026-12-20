import { env } from "@mon/config";
import { formatMoney, parseMoney } from "@mon/core";
import { db, schema } from "@mon/db";
import { and, eq, inArray, sql } from "drizzle-orm";
import { Router, type Request, type Response } from "express";
import Stripe from "stripe";
import { z } from "zod";

import { AppError } from "../../lib/errors.js";
import { logger } from "../../lib/logger.js";
import { asyncHandler } from "../../middleware/error-handler.js";
import { requireAuth } from "../../middleware/require-auth.js";
import { validate } from "../../middleware/validate.js";
import { sendPaymentReceiptMail } from "../orders/order-mail.js";
import { onlineMethodTypes } from "../orders/payment-details.js";
import { recordPayment } from "./payments.service.js";

const { orders, payments } = schema;

/**
 * Online payment through Stripe Checkout.
 *
 * The customer is sent to Stripe's own payment page — card, PayPal, SEPA
 * direct debit, Apple and Google Pay, whichever the business switched on in
 * the Stripe dashboard — so no card or account number ever touches this
 * server. What it pays: the deposit when nothing has been paid yet and the
 * booking asks for one, otherwise what is still open. The payment is booked
 * only when Stripe's signed webhook says the money is there (a SEPA debit can
 * take days), never because the browser came back to the success page.
 *
 * Without STRIPE_SECRET_KEY and STRIPE_WEBHOOK_SECRET nothing here is offered.
 */

let client: Stripe | null = null;
function stripe(): Stripe {
  if (!env.STRIPE_SECRET_KEY) throw AppError.unprocessable("Online payment is not set up.");
  client ??= new Stripe(env.STRIPE_SECRET_KEY);
  return client;
}

export function onlinePaymentEnabled(): boolean {
  return Boolean(env.STRIPE_SECRET_KEY && env.STRIPE_WEBHOOK_SECRET);
}

type Kind = "deposit" | "balance";
interface Charge {
  id: string;
  amount: string;
  kind: Kind;
}

const KIND_LABEL: Record<string, Record<Kind, string>> = {
  de: { deposit: "Anzahlung", balance: "Zahlung" },
  en: { deposit: "Deposit", balance: "Payment" },
  ar: { deposit: "دفعة أولى", balance: "دفعة" },
  tr: { deposit: "Ön ödeme", balance: "Ödeme" },
};

/** Stripe Checkout speaks de, en and tr; Arabic visitors get the browser's language. */
const CHECKOUT_LOCALE: Record<string, Stripe.Checkout.SessionCreateParams.Locale> = { de: "de", en: "en", tr: "tr", ar: "auto" };

/** What one order would be charged now: the deposit first, else what is open. */
export function chargeFor(order: Pick<typeof orders.$inferSelect, "id" | "totalGross" | "paidAmount" | "depositAmount" | "status">): Charge | null {
  // Paid once the office has confirmed the booking, not while it is checked.
  if (order.status !== "confirmed" && order.status !== "completed") return null;
  const total = parseMoney(order.totalGross);
  const paid = parseMoney(order.paidAmount);
  const deposit = parseMoney(order.depositAmount ?? "0");
  const open = total - paid;
  if (open <= 0) return null;
  if (paid === 0 && deposit > 0 && deposit < total) return { id: order.id, amount: formatMoney(deposit), kind: "deposit" };
  return { id: order.id, amount: formatMoney(open), kind: "balance" };
}

export const onlinePaymentsRouter: Router = Router();

/** Whether the site may offer online payment at all. */
onlinePaymentsRouter.get("/config", (_req, res) => {
  res.set("Cache-Control", "public, max-age=60").json({ enabled: onlinePaymentEnabled() });
});

const checkoutBody = z.object({
  orderIds: z.array(z.string().uuid()).min(1).max(5),
  locale: z.enum(["de", "en", "ar", "tr"]).default("de"),
});

/** Opens a Stripe Checkout page for the signed-in customer's own bookings. */
onlinePaymentsRouter.post(
  "/checkout",
  requireAuth,
  validate({ body: checkoutBody }),
  asyncHandler(async (req, res) => {
    if (!onlinePaymentEnabled()) throw AppError.unprocessable("Online payment is not set up.");
    const { orderIds, locale } = req.body as z.infer<typeof checkoutBody>;

    const rows = await db
      .select()
      .from(orders)
      .where(and(inArray(orders.id, orderIds), eq(orders.userId, req.user!.id)));
    if (rows.length !== new Set(orderIds).size) throw AppError.notFound("Order");

    const charges = rows.map((row) => ({ row, charge: chargeFor(row) })).filter((entry): entry is { row: typeof entry.row; charge: Charge } => entry.charge !== null);
    if (!charges.length) throw AppError.unprocessable("Nothing is open on these bookings.");

    const base = env.WEB_ORIGIN.replace(/\/+$/, "");
    const back = `${base}/${locale}/konto/auftraege/${charges[0]!.row.id}`;
    const params: Stripe.Checkout.SessionCreateParams = {
      mode: "payment",
      customer_email: charges[0]!.row.contactEmail,
      locale: CHECKOUT_LOCALE[locale] ?? "auto",
      line_items: charges.map(({ row, charge }) => ({
        quantity: 1,
        price_data: {
          currency: "eur",
          unit_amount: Math.round(Number(charge.amount) * 100),
          product_data: { name: `${(KIND_LABEL[locale] ?? KIND_LABEL.de!)[charge.kind]} ${row.reference}` },
        },
      })),
      // What the webhook books, per order: carried on the session itself so a
      // payment arriving days later (SEPA) still knows what it was for.
      metadata: { charges: JSON.stringify(charges.map(({ charge }) => charge)), userId: req.user!.id },
      payment_intent_data: { description: charges.map(({ row }) => row.reference).join(", ") },
      success_url: `${back}?payment=success`,
      cancel_url: `${back}?payment=cancelled`,
    };
    // The page opens on the method chosen in the planner (card, PayPal, SEPA,
    // Klarna). When that method is not switched on in the Stripe account,
    // Stripe refuses it: the page then offers whatever the account has.
    const types = onlineMethodTypes(charges[0]!.row);
    let session: Stripe.Checkout.Session;
    try {
      try {
        session = await stripe().checkout.sessions.create(
          types ? { ...params, allowed_payment_method_types: types as Stripe.Checkout.SessionCreateParams.AllowedPaymentMethodType[] } : params,
        );
      } catch (error) {
        // Only a refused parameter (the method is not switched on) is worth a second try.
        if (!types || !(error instanceof Stripe.errors.StripeInvalidRequestError)) throw error;
        logger.warn({ err: error, types }, "Stripe refused the chosen payment method; opening checkout with every method");
        session = await stripe().checkout.sessions.create(params);
      }
    } catch (error) {
      // Stripe down or slow: nothing was charged and the customer can try again
      // (the page says so). A 503, not an unexpected 500.
      if (error instanceof Stripe.errors.StripeConnectionError || error instanceof Stripe.errors.StripeAPIError || error instanceof Stripe.errors.StripeRateLimitError) {
        logger.warn({ err: error }, "Stripe unreachable; checkout not opened");
        throw new AppError("SERVICE_UNAVAILABLE", 503, "Online payment is unavailable right now. Nothing was charged; try again in a moment.");
      }
      throw error;
    }

    logger.info({ session: session.id, orders: charges.map(({ row }) => row.reference) }, "Stripe checkout opened");
    res.status(201).json({ url: session.url });
  }),
);

/**
 * Books a paid Checkout session. Idempotent: Stripe retries webhooks, and the
 * payment's reference (session and order) is recorded once only.
 */
export async function bookPaidSession(session: Pick<Stripe.Checkout.Session, "id" | "payment_status" | "metadata">): Promise<number> {
  if (session.payment_status !== "paid") return 0;
  let charges: Charge[];
  try {
    charges = z.array(z.object({ id: z.string().uuid(), amount: z.string(), kind: z.enum(["deposit", "balance"]) })).parse(JSON.parse(session.metadata?.charges ?? "[]"));
  } catch {
    logger.error({ session: session.id }, "Stripe session without readable charges: book it by hand");
    return 0;
  }

  let booked = 0;
  for (const charge of charges) {
    const reference = `stripe:${session.id}:${charge.id.slice(0, 8)}`;
    try {
      const result = await db.transaction(async (tx) => {
        // Stripe can deliver the same event twice at the same moment. The
        // lock makes the second delivery wait and then find the first's row,
        // instead of both seeing none and booking the money twice.
        await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${reference}))`);
        const [already] = await tx.select({ id: payments.id }).from(payments).where(eq(payments.reference, reference)).limit(1);
        if (already) return null;
        return recordPayment(tx, charge.id, { amount: charge.amount, kind: charge.kind, method: "online", reference, note: "Stripe" }, null, {
          actor: { name: "Online-Zahlung (Stripe)", isSystem: true },
        });
      });
      if (!result) continue;
      booked += 1;
      await sendPaymentReceiptMail(result.order, { amount: charge.amount, kind: charge.kind, method: "online" });
    } catch (error) {
      // Money arrived that could not be booked (the order changed meanwhile):
      // the office must see it, so it is logged loudly and never dropped.
      logger.error({ err: error, session: session.id, order: charge.id, amount: charge.amount }, "Stripe payment received but not booked: book it by hand");
    }
  }
  return booked;
}

/** Stripe's webhook. Mounted with the raw body: the signature is over the exact bytes. */
export async function stripeWebhook(req: Request, res: Response): Promise<void> {
  if (!onlinePaymentEnabled()) {
    res.status(404).end();
    return;
  }
  let event: Stripe.Event;
  try {
    event = stripe().webhooks.constructEvent(req.body as Buffer, String(req.headers["stripe-signature"] ?? ""), env.STRIPE_WEBHOOK_SECRET!);
  } catch (error) {
    logger.warn({ err: error }, "Stripe webhook with a bad signature");
    res.status(400).json({ error: { code: "BAD_SIGNATURE", message: "Invalid signature." } });
    return;
  }

  if (event.type === "checkout.session.completed" || event.type === "checkout.session.async_payment_succeeded") {
    await bookPaidSession(event.data.object);
  } else if (event.type === "checkout.session.async_payment_failed") {
    logger.warn({ session: event.data.object.id }, "Online payment failed (e.g. SEPA debit returned)");
  }
  res.json({ received: true });
}
