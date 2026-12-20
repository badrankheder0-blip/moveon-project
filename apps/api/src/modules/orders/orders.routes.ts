import { Router, type Request } from "express";
import { z } from "zod";

import { db, schema } from "@mon/db";
import { and, count, eq } from "drizzle-orm";

import { AppError } from "../../lib/errors.js";
import { singleFlight } from "../../lib/single-flight.js";
import { assertPhotoRoom, customerPhoto, receiveCustomerPhoto } from "../../lib/customer-photos.js";
import { uploadRateLimit } from "../../middleware/rate-limit.js";
import { requesterOf } from "../approvals/approvals.routes.js";
import { recordAudit } from "../audit/audit.service.js";
import { draftInvoiceAfter } from "../invoices/auto-draft.js";
import { asyncHandler } from "../../middleware/error-handler.js";
import { requireAuth } from "../../middleware/require-auth.js";
import { hasPermission, requirePermission } from "../../middleware/require-permission.js";
import { validate, validatedParams, validatedQuery } from "../../middleware/validate.js";
import { eventsFor } from "./orders.state-machine.js";
import { feedRoom, publishToMany } from "../../realtime/gateway.js";
import { notifyTeamOffer } from "../crew/team-offers.js";
import { sendOrderStageMail, stageForStatus } from "./order-mail.js";
import { fillProfileFromBooking } from "../../lib/profile-from-booking.js";
import { deliverOrderQuote, hasPricedOrderQuote, orderQuoteFile, sendOrderQuoteAgain } from "./order-quote.js";
import { bundleOverviewFile, bundleSummaryFor, createBundle, deliverBundle, getBundle } from "./order-bundles.js";
import { calendarVisits } from "./order-day.routes.js";
import * as ordersAdmin from "./orders.admin.js";
import * as ordersService from "./orders.service.js";
import {
  calendarQuerySchema,
  changeStatusSchema,
  createOrderSchema,
  dateChangeSchema,
  decideDateChangeSchema,
  listOrdersSchema,
  updateOrderSchema,
  cancelOrderSchema,
} from "./orders.schema.js";

export const ordersRouter: Router = Router();

// Every order route requires a verified identity. There is no client-side
// guard anywhere in this stack.
ordersRouter.use(requireAuth);

const idParam = z.object({ id: z.string().uuid() });
const requestParam = z.object({ id: z.string().uuid(), requestId: z.string().uuid() });

const contextOf = (req: Request) => ({
  actor: { id: req.user!.id, email: req.user!.email },
  ipAddress: req.ip,
  requestId: req.requestId,
});

const bundleParam = z.object({ id: z.string().uuid() });

/**
 * Several services booked in one go: the planner opens a bundle first and
 * names it on each order, then asks for the one overview email.
 */
ordersRouter.post(
  "/bundles",
  asyncHandler(async (req, res) => {
    res.status(201).json(await createBundle(req.user!.id));
  }),
);

ordersRouter.post(
  "/bundles/:id/send",
  validate({ params: bundleParam }),
  asyncHandler(async (req, res) => {
    const bundle = await getBundle(validatedParams<{ id: string }>(req).id);
    if (!bundle || bundle.userId !== req.user!.id) throw AppError.notFound("Booking");
    // After the response: the per-service confirmations go out first.
    res.status(202).json({ reference: bundle.reference });
    setTimeout(() => void deliverBundle(bundle.id), 1500);
  }),
);

/** The combined overview PDF, for the customer and for staff. */
ordersRouter.get(
  "/bundles/:id/overview.pdf",
  validate({ params: bundleParam }),
  asyncHandler(async (req, res) => {
    const bundle = await getBundle(validatedParams<{ id: string }>(req).id);
    if (!bundle || (bundle.userId !== req.user!.id && !(await hasPermission(req.user!.id, "orders.read")))) throw AppError.notFound("Booking");
    const file = await bundleOverviewFile(bundle);
    res.set("Cache-Control", "private, no-store").attachment(file.filename).send(file.data);
  }),
);

ordersRouter.get(
  "/bundles/:id",
  validate({ params: bundleParam }),
  asyncHandler(async (req, res) => {
    const bundle = await getBundle(validatedParams<{ id: string }>(req).id);
    if (!bundle || (bundle.userId !== req.user!.id && !(await hasPermission(req.user!.id, "orders.read")))) throw AppError.notFound("Booking");
    res.json(await bundleSummaryFor(bundle.id));
  }),
);

/** Book a quote. The price comes from the stored quote, never the request. */
ordersRouter.post(
  "/",
  validate({ body: createOrderSchema }),
  asyncHandler(async (req, res) => {
    const order = await ordersService.createOrder(req.body, req.user!.id, {
      actor: { id: req.user!.id, email: req.user!.email },
      ipAddress: req.ip,
      requestId: req.requestId,
    });

    // Emitted only once the transaction above has committed, so the admin
    // board never shows an order the database rolled back.
    await publishToMany(
      [feedRoom("orders.read"), `user:${req.user!.id}`],
      "order.created",
      { id: order.id, reference: order.reference, status: order.status },
    );

    if (order.status === "confirmed") {
      // The PDF and pending send already committed with the booking.
      void deliverOrderQuote(order);
    } else {
      await sendOrderStageMail(order, "submitted");
    }
    if (order.teamId) void notifyTeamOffer(order.id);
    await fillProfileFromBooking(order.userId, {
      phone: order.contactPhone,
      company: order.answers?.company?.value,
      // The customer's own billing address becomes their profile address when it has none.
      billingAddress: order.billing?.payer === "self" ? order.billing.address : null,
    });
    res.status(201).json(order);
  }),
);

/** The booking owner's own PDF: the same document the dashboard prints, as the order stands now. */
ordersRouter.get(
  "/:id/quote.pdf",
  validate({ params: idParam }),
  asyncHandler(async (req, res) => {
    const order = await ordersService.getOrderById(validatedParams<{ id: string }>(req).id);
    if (order.userId !== req.user!.id || !hasPricedOrderQuote(order)) throw AppError.notFound("Quote");

    const file = await orderQuoteFile(order);
    res.set("Cache-Control", "private, no-store").attachment(file.filename).send(file.data);
  }),
);

/**
 * Customers see only their own orders; staff holding `orders.read` see all.
 *
 * No route-level guard: a customer is entitled to this route, just to a
 * narrower result. The filter is forced server-side rather than read from a
 * query param, so widening it is not something a client can ask for.
 */
ordersRouter.get(
  "/",
  validate({ query: listOrdersSchema }),
  asyncHandler(async (req, res) => {
    const seesEveryOrder = await hasPermission(req.user!.id, "orders.read");
    const query = validatedQuery<z.infer<typeof listOrdersSchema>>(req);

    const result = await ordersService.listOrders({
      ...query,
      userId: seesEveryOrder ? undefined : req.user!.id,
      staff: seesEveryOrder,
    });

    res.json(result);
  }),
);

// The Orders page's Excel and PDF downloads are the "orders" table of
// /api/exports: the owner's approval for anyone else, and an audit entry with
// the page, the filters and the format.

/**
 * The calendar: every job with a day in the range. Registered before `/:id`
 * so "calendar" is never read as an order id.
 */
ordersRouter.get(
  "/calendar",
  requirePermission("orders.read"),
  validate({ query: calendarQuerySchema }),
  asyncHandler(async (req, res) => {
    const { from, to } = validatedQuery<z.infer<typeof calendarQuerySchema>>(req);
    const [jobs, visits] = await Promise.all([
      ordersAdmin.calendarJobs(from, to),
      hasPermission(req.user!.id, "quotes.read").then((may) => (may ? calendarVisits(from, to) : [])),
    ]);
    res.json({ ...jobs, visits });
  }),
);

/** The live map: open jobs, their crew, vehicle and cargo. */
ordersRouter.get(
  "/dispatch",
  requirePermission("orders.read"),
  asyncHandler(async (_req, res) => {
    res.json(await ordersAdmin.dispatchBoard());
  }),
);

/** The teams and vehicles an order can be assigned to. */
ordersRouter.get(
  "/assignable",
  requirePermission("orders.read"),
  asyncHandler(async (_req, res) => {
    res.json(await ordersAdmin.fleetOptions());
  }),
);

/**
 * Readable by the customer who placed it, and by staff holding `orders.read`.
 *
 * Ownership is checked first and on its own terms: the permission only widens
 * who else may read, it never stands in for the owner check.
 */
ordersRouter.get(
  "/:id",
  validate({ params: idParam }),
  asyncHandler(async (req, res) => {
    const order = await ordersService.getOrderById(validatedParams<{ id: string }>(req).id);
    const staff = await hasPermission(req.user!.id, "orders.read");

    if (order.userId !== req.user!.id && !staff) {
      // 404 rather than 403: confirming an order exists but is not yours leaks
      // its existence to anyone probing ids.
      throw AppError.notFound("Order");
    }

    // Booked with other services: the booking they share, with its one deposit.
    res.json({ ...(await ordersAdmin.orderDetail(order, staff)), bundle: await bundleSummaryFor(order.bundleId) });
  }),
);

/**
 * The office's edits: crew and vehicle, internal notes, booking answers and
 * price lines. Each part asks for its own capability, so a role that may
 * dispatch crews but not reprice cannot do the second through this route.
 */
ordersRouter.patch(
  "/:id",
  validate({ params: idParam, body: updateOrderSchema }),
  asyncHandler(async (req, res) => {
    const body = req.body as z.infer<typeof updateOrderSchema>;
    const userId = req.user!.id;

    if ((body.teamId !== undefined || body.vehicleId !== undefined) && !(await hasPermission(userId, "orders.assign"))) {
      throw AppError.insufficientRole("orders.assign");
    }
    if (
      (body.internalNotes !== undefined || body.answers !== undefined || body.lines !== undefined) &&
      !(await hasPermission(userId, "orders.write"))
    ) {
      throw AppError.insufficientRole("orders.write");
    }

    const result = await ordersAdmin.updateOrder(validatedParams<{ id: string }>(req).id, body, contextOf(req));

    if (result.teamChanged && result.order.teamId) void notifyTeamOffer(result.order.id);

    // A moved date frees one day and fills another.
    // The customer holds a confirmation with the old date: tell them the new one.
    if ((result.dateMoved || result.timeMoved) && result.order.status === "confirmed") {
      await sendOrderStageMail(result.order, "date_moved");
    }
    if (result.dateMoved) {
      await publishToMany([feedRoom("orders.read"), `order:${result.order.id}`], "availability.changed", {
        id: result.order.id,
        reference: result.order.reference,
        status: result.order.status,
      });
    }

    res.json(await ordersAdmin.orderDetail(result.order, true));
  }),
);

/**
 * Emails the customer the order's current price. The lines are saved first
 * through PATCH; this only sends, and records when it did.
 */
ordersRouter.post(
  "/:id/send-quote",
  requirePermission("orders.write"),
  validate({ params: idParam }),
  asyncHandler(async (req, res) => {
    // One send at a time per order: a double click mails the offer once.
    await singleFlight(`order-quote-send:${validatedParams<{ id: string }>(req).id}`, async () => {
      const order = await ordersService.getOrderById(validatedParams<{ id: string }>(req).id);

      if (order.status === "cancelled" || order.status === "completed") {
        throw AppError.conflict("INVALID_STATE_TRANSITION", `An order that is ${order.status} cannot be quoted again.`);
      }
      if (!hasPricedOrderQuote(order)) {
        throw AppError.unprocessable("Add at least one price line before sending the quote.");
      }

      const sent = await sendOrderQuoteAgain(order, contextOf(req));
      if (!sent) {
        throw new AppError("SERVICE_UNAVAILABLE", 503, "The quote email could not be sent. Try again in a moment.");
      }

      res.json(await ordersAdmin.orderDetail(order, true));
    });
  }),
);

/**
 * A customer asks to move their own booking; staff may file one for them.
 * The office approves or declines it on the order page.
 */
ordersRouter.post(
  "/:id/date-change",
  validate({ params: idParam, body: dateChangeSchema }),
  asyncHandler(async (req, res) => {
    const order = await ordersService.getOrderById(validatedParams<{ id: string }>(req).id);

    if (order.userId !== req.user!.id && !(await hasPermission(req.user!.id, "orders.write"))) {
      throw AppError.notFound("Order");
    }

    const request = await ordersAdmin.requestDateChange(order, req.body, contextOf(req), { forCustomer: order.userId === req.user!.id });
    res.status(201).json(request);
  }),
);

for (const decision of ["approve", "decline"] as const) {
  ordersRouter.post(
    `/:id/date-change/:requestId/${decision}`,
    requirePermission("orders.write"),
    validate({ params: requestParam, body: decideDateChangeSchema }),
    asyncHandler(async (req, res) => {
      const { id, requestId } = validatedParams<z.infer<typeof requestParam>>(req);
      const order = await ordersAdmin.decideDateChange(
        id,
        requestId,
        decision === "approve",
        (req.body as z.infer<typeof decideDateChangeSchema>).note,
        contextOf(req),
      );

      if (decision === "approve") {
        await publishToMany([feedRoom("orders.read"), `user:${order.userId}`, `order:${order.id}`], "availability.changed", {
          id: order.id,
          reference: order.reference,
          status: order.status,
        });
      }

      // The customer asked; they are told the answer either way.
      await sendOrderStageMail(order, decision === "approve" ? "rescheduled" : "date_declined");

      res.json(await ordersAdmin.orderDetail(order, true));
    }),
  );
}

/** Status changes are staff-only and pass through the state machine. */
ordersRouter.patch(
  "/:id/status",
  requirePermission("orders.write"),
  validate({ params: idParam, body: changeStatusSchema }),
  asyncHandler(async (req, res) => {
    // Cancelling is a separate capability, and this route can reach it through
    // the status body. Checked here so a role that may edit an order but not
    // call it off cannot do so by choosing "cancelled" from the dropdown.
    if (req.body.status === "cancelled" && !(await hasPermission(req.user!.id, "orders.cancel"))) {
      throw AppError.insufficientRole("orders.cancel");
    }

    const order = await ordersService.changeStatus(validatedParams<{ id: string }>(req).id, req.body.status, {
      actor: { id: req.user!.id, email: req.user!.email },
      reason: req.body.reason,
      completedOn: req.body.completedOn,
      ipAddress: req.ip,
      requestId: req.requestId,
    });
    await draftInvoiceAfter(order, requesterOf(req));

    for (const event of eventsFor(order.status)) {
      await publishToMany(
        [feedRoom("orders.read"), `user:${order.userId}`, `order:${order.id}`],
        event,
        { id: order.id, reference: order.reference, status: order.status },
      );
    }

    // Confirming a priced booking sends the confirmation the customer waits
    // for: the PDF and how to pay the deposit (once for a booking of several
    // services). Other changes send the stage's own email.
    if (order.status === "confirmed" && hasPricedOrderQuote(order)) {
      void sendOrderQuoteAgain(order, contextOf(req)).catch(() => undefined);
    } else {
      await sendOrderStageMail(order, stageForStatus(order.status));
    }
    // A booking of several services gets its one overview once every service is decided.
    if (order.bundleId && (order.status === "confirmed" || order.status === "cancelled")) {
      const bundleId = order.bundleId;
      setTimeout(() => void deliverBundle(bundleId), 2500);
    }

    res.json(order);
  }),
);

/**
 * The customer adds a photo to their own booking (the planner sends the ones
 * chosen there right after booking). It joins the order's files, where the
 * office and the team see it.
 */
ordersRouter.post(
  "/:id/photos",
  uploadRateLimit,
  validate({ params: idParam }),
  receiveCustomerPhoto,
  asyncHandler(async (req, res) => {
    const order = await ordersService.getOrderById(validatedParams<{ id: string }>(req).id);
    if (order.userId !== req.user!.id) throw AppError.notFound("Order");
    if (order.status === "cancelled" || order.status === "completed") {
      throw AppError.conflict("INVALID_STATE_TRANSITION", "Photos can only be added to an open booking.");
    }
    const photo = customerPhoto(req.file);
    const { orderFiles } = schema;
    await db.transaction(async (tx) => {
      // One upload at a time per booking: photos sent together must not all
      // count the same "9 so far" and pass the limit together.
      await tx.select({ id: schema.orders.id }).from(schema.orders).where(eq(schema.orders.id, order.id)).for("update");
      const [{ value: existing } = { value: 0 }] = await tx
        .select({ value: count() })
        .from(orderFiles)
        .where(and(eq(orderFiles.orderId, order.id), eq(orderFiles.uploadedBy, req.user!.id)));
      assertPhotoRoom(existing);
      await tx.insert(orderFiles).values({ orderId: order.id, name: photo.name, contentType: photo.contentType, bytes: photo.bytes, data: photo.data, uploadedBy: req.user!.id, uploaderName: "Kunde" });
      await recordAudit(
        { actor: { id: req.user!.id, email: req.user!.email }, action: "order.file_added", entityType: "order", entityId: order.id, entityLabel: order.reference, changes: { file: photo.name, by: "customer" }, ipAddress: req.ip, requestId: req.requestId },
        tx,
      );
    });
    res.status(201).json({ ok: true });
  }),
);

/** Shows the fee before the owner is asked to confirm a cancellation. */
ordersRouter.get(
  "/:id/cancel",
  validate({ params: idParam }),
  asyncHandler(async (req, res) => {
    const order = await ordersService.getOrderById(validatedParams<{ id: string }>(req).id);
    if (order.userId !== req.user!.id) throw AppError.notFound("Order");
    res.set("Cache-Control", "private, no-store").json(await ordersService.previewCustomerCancellation(order));
  }),
);

/** Staff holding `orders.cancel` may also cancel on the customer's behalf. */
ordersRouter.post(
  "/:id/cancel",
  validate({ params: idParam, body: cancelOrderSchema }),
  asyncHandler(async (req, res) => {
    const existing = await ordersService.getOrderById(validatedParams<{ id: string }>(req).id);

    const isOwner = existing.userId === req.user!.id;
    if (!isOwner && !(await hasPermission(req.user!.id, "orders.cancel"))) {
      throw AppError.notFound("Order");
    }

    const order = await ordersService.changeStatus(validatedParams<{ id: string }>(req).id, "cancelled", {
      actor: { id: req.user!.id, email: req.user!.email },
      reason: req.body.reason,
      ...(isOwner ? { customerCancellation: { acceptedFee: req.body.acceptedFee } } : { staffFee: req.body.fee }),
      ipAddress: req.ip,
      requestId: req.requestId,
    });
    // A fee is invoiced at once (as a draft for the office to send).
    await draftInvoiceAfter(order, isOwner ? null : requesterOf(req));

    for (const event of eventsFor(order.status)) {
      await publishToMany(
        [feedRoom("orders.read"), `user:${order.userId}`, `order:${order.id}`],
        event,
        { id: order.id, reference: order.reference, status: order.status },
      );
    }

    await sendOrderStageMail(order, stageForStatus(order.status));

    res.json(order);
  }),
);
