import { Router } from "express";
import { z } from "zod";

import { assertBookingAccountType } from "../../lib/booking-account.js";
import { asyncHandler } from "../../middleware/error-handler.js";
import { optionalAuth } from "../../middleware/require-auth.js";
import { hasPermission } from "../../middleware/require-permission.js";
import { quoteRateLimit } from "../../middleware/rate-limit.js";
import { validate, validatedParams } from "../../middleware/validate.js";
import { estimateDistanceKm } from "../geocoding/geocoding.service.js";
import * as quotesService from "./quotes.service.js";
import { createQuoteSchema } from "./quotes.schema.js";
import { planPdfSchema, renderPlanPdf, type PlanPdfInput } from "./plan-pdf.js";

export const quotesRouter: Router = Router();

/**
 * The calculator is deliberately open to anonymous visitors — requiring an
 * account before showing a price was the biggest drop-off in the old funnel.
 * The quote is adopted by the account at signup.
 */
quotesRouter.post(
  "/",
  optionalAuth,
  quoteRateLimit,
  validate({ body: createQuoteSchema }),
  asyncHandler(async (req, res) => {
    const { input } = req.body;
    if (req.user?.role === "customer") assertBookingAccountType(req.user.customerType, input.customerType);

    // Distance is resolved server-side. The client cannot assert a shorter
    // trip to lower the price.
    const distanceKm =
      input.serviceType === "moving" && input.destinationAddress
        ? await estimateDistanceKm(input.originAddress, input.destinationAddress)
        : 0;

    const quote = await quotesService.createQuote(input, {
      userId: req.user?.id,
      // So a code limited to other customers is refused while signed in;
      // a visitor's estimate is checked again at booking.
      email: req.user?.email,
      distanceKm,
    });

    res.status(201).json(quote);
  }),
);

/**
 * How many working days a job takes (1 or 2), priced but not saved. The
 * planner's calendar uses it so a long job is not offered a Saturday whose
 * Sunday it would also need.
 */
quotesRouter.post(
  "/duration",
  optionalAuth,
  quoteRateLimit,
  validate({ body: createQuoteSchema }),
  asyncHandler(async (req, res) => {
    const { input } = req.body;
    const distanceKm =
      input.serviceType === "moving" && input.destinationAddress
        ? await estimateDistanceKm(input.originAddress, input.destinationAddress)
        : 0;
    res.json(await quotesService.estimateJobDays(input, distanceKm));
  }),
);

/**
 * The planner's plan as a PDF offer, to save or print. Open to visitors like
 * the quotes it prints; the prices come from the stored quotes, never from
 * the request.
 */
quotesRouter.post(
  "/plan-pdf",
  optionalAuth,
  quoteRateLimit,
  validate({ body: planPdfSchema }),
  asyncHandler(async (req, res) => {
    const pdf = await renderPlanPdf(req.body as PlanPdfInput, req.user?.id);
    res.setHeader("Content-Type", "application/pdf");
    res.setHeader("Content-Disposition", 'attachment; filename="plan.pdf"');
    res.setHeader("Cache-Control", "no-store");
    res.send(pdf);
  }),
);

quotesRouter.get(
  "/:id",
  optionalAuth,
  validate({ params: z.object({ id: z.string().uuid() }) }),
  asyncHandler(async (req, res) => {
    const quote = await quotesService.getQuote(validatedParams<{ id: string }>(req).id);

    // An anonymous quote is readable by anyone holding its unguessable id;
    // one tied to an account is not readable by a different account. Staff
    // working the enquiry need that same quote, so ownership is widened by
    // capability rather than replaced by it: a caller without `quotes.read`
    // still reaches nothing but their own. The capability is only consulted
    // once ownership has failed, so owners and anonymous holders pay nothing
    // for the extra lookup.
    if (quote.userId && quote.userId !== req.user?.id) {
      const staffMayRead = req.user
        ? await hasPermission(req.user.id, "quotes.read")
        : false;

      if (!staffMayRead) {
        res.status(404).json({ error: { code: "NOT_FOUND", message: "Quote was not found.", requestId: req.requestId } });
        return;
      }
    }

    res.json(quote);
  }),
);
