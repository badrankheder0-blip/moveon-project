import { isProduction } from "@mon/config";
import { PricingError } from "@mon/core";
import type { NextFunction, Request, Response } from "express";
import { ZodError } from "zod";

import { errorLocale, translateError } from "../lib/error-i18n.js";
import { AppError, type ErrorResponseBody } from "../lib/errors.js";
import { logger } from "../lib/logger.js";
import { postgresError, sqlState, type PostgresError } from "../lib/postgres-error.js";

/**
 * The single place an error becomes an HTTP response.
 *
 * Two rules it enforces:
 *
 *  1. **Nothing unexpected leaks.** Only `AppError` messages are sent to the
 *     client. An unrecognised error becomes a generic 500 — a database error
 *     string can contain table names, column names and sometimes row values.
 *
 *  2. **Everything is logged with its request id**, so the generic message the
 *     client sees can still be traced to a precise stack server-side.
 */
export function errorHandler(
  error: unknown,
  req: Request,
  res: Response,
  next: NextFunction,
): void {
  // Delegate to Express if the response already started streaming.
  if (res.headersSent) {
    next(error);
    return;
  }

  const requestId = req.requestId ?? "unknown";
  const appError = normalize(error);

  const logPayload = {
    requestId,
    code: appError.code,
    statusCode: appError.statusCode,
    method: req.method,
    path: req.originalUrl,
    userId: req.user?.id,
  };

  if (appError.statusCode >= 500) {
    logger.error({ ...logPayload, err: error }, schemaBehind(error) ? SCHEMA_BEHIND : appError.message);
  } else {
    logger.warn(logPayload, appError.message);
  }

  // In the language the caller asked for (the site sends the page's); English otherwise.
  const locale = errorLocale(req.headers["accept-language"]);
  const message = appError.statusCode >= 500 && isProduction ? "An unexpected error occurred." : appError.message;
  const body: ErrorResponseBody = {
    error: {
      code: appError.code,
      // A 500's real message may describe internals, so replace it outright.
      message: translateError(message, locale),
      ...(appError.details !== undefined ? { details: translateIssues(appError.details, locale) } : {}),
      requestId,
    },
  };

  res.status(appError.statusCode).json(body);
}

/** Maps known error types onto the AppError vocabulary. */
/** Validation issues carry their own messages ("The amount must be above 0."): those too. */
function translateIssues(details: unknown, locale: ReturnType<typeof errorLocale>): unknown {
  if (!locale || !details || typeof details !== "object" || !Array.isArray((details as { issues?: unknown }).issues)) return details;
  const issues = (details as { issues: { message?: unknown }[] }).issues.map((issue) =>
    typeof issue.message === "string" ? { ...issue, message: translateError(issue.message, locale) } : issue,
  );
  return { ...(details as object), issues };
}

function normalize(error: unknown): AppError {
  if (error instanceof AppError) {
    return error;
  }

  if (error instanceof ZodError) {
    return new AppError("VALIDATION_FAILED", 422, "Request validation failed.", {
      issues: error.issues.map((issue) => ({
        path: issue.path.join("."),
        message: issue.message,
      })),
    });
  }

  if (error instanceof PricingError) {
    return new AppError("PRICING_FAILED", 422, error.message, { reason: error.code });
  }

  const bodyError = requestBodyError(error);
  if (bodyError) {
    return bodyError;
  }

  const database = postgresError(error);
  if (database) {
    return mapPostgresError(database);
  }

  return AppError.internal();
}

/**
 * The body parser rejects a request before any route sees it: JSON that does
 * not parse, a body over the size limit, a charset it cannot read. Those are
 * the client's mistakes and get a 4xx, not a logged server error.
 */
function requestBodyError(error: unknown): AppError | null {
  const { type, status } = (error ?? {}) as { type?: unknown; status?: unknown };
  if (typeof type !== "string" || typeof status !== "number" || status < 400 || status >= 500) {
    return null;
  }
  switch (type) {
    case "entity.parse.failed":
      return AppError.badRequest("The request body is not valid JSON.");
    case "entity.too.large":
      return new AppError("PAYLOAD_TOO_LARGE", 413, "The request body is too large.");
    case "charset.unsupported":
    case "encoding.unsupported":
      return new AppError("UNSUPPORTED_MEDIA_TYPE", 415, "The request body's encoding is not supported.");
    default:
      return AppError.badRequest("The request body could not be read.");
  }
}

/**
 * Translates Postgres constraint violations into meaningful client errors,
 * rather than letting every one of them surface as an opaque 500.
 */
function mapPostgresError(error: PostgresError): AppError {
  switch (error.code) {
    case "23505": // unique_violation
      if (error.constraint_name?.includes("users_email")) {
        return AppError.conflict("EMAIL_TAKEN", "An account with this email already exists.");
      }
      return AppError.conflict("CONFLICT", "This record already exists.");

    case "23503": // foreign_key_violation
      return AppError.badRequest("A referenced record does not exist.");

    case "23514": // check_violation
      return AppError.unprocessable("A value violates a database constraint.");

    case "40001": // serialization_failure — lost a race, safe to retry
      return AppError.conflict("CONFLICT", "The resource changed concurrently. Please retry.");

    case "57014": // query_canceled (statement timeout)
      return new AppError("SERVICE_UNAVAILABLE", 503, "The request took too long.");

    default:
      return AppError.internal();
  }
}

/** Terminal 404 for unmatched routes. Mount after all other routes. */
export function notFoundHandler(req: Request, _res: Response, next: NextFunction): void {
  next(AppError.notFound(`Route ${req.method} ${req.originalUrl}`));
}

/**
 * Wraps an async handler so a rejected promise reaches the error handler.
 *
 * Express 4 does not await handlers, so without this an async throw becomes an
 * unhandled rejection and the client is left hanging until timeout.
 */
export function asyncHandler<T extends Request>(
  handler: (req: T, res: Response, next: NextFunction) => Promise<unknown>,
) {
  return (req: T, res: Response, next: NextFunction): void => {
    handler(req, res, next).catch(next);
  };
}

/**
 * A missing table or column: the code is newer than the database, almost
 * always because `pnpm db:migrate` was not run after an update. Said in so
 * many words in the log, since the customer only sees a generic error.
 */
const SCHEMA_BEHIND = "Database schema is behind the code (missing table or column): run `pnpm db:migrate`";

function schemaBehind(error: unknown): boolean {
  const code = sqlState(error);
  return code === "42703" || code === "42P01";
}
