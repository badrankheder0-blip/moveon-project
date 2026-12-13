import { randomBytes, timingSafeEqual } from "node:crypto";

import type { RequestHandler } from "express";
import multer from "multer";

import { AppError } from "./errors.js";
import { detectOfficeFile, officeFileName } from "./office-files.js";
import { redis } from "./redis.js";

/**
 * Photos a customer adds to their own booking or request in the planner:
 * rooms, stairs, tight corners, what is to be cleared. The office and the
 * team see them with the order; before, they never left the browser.
 *
 * Photos only (JPEG, PNG, WebP, checked by their bytes), each at most 10 MB,
 * and at most MAX_CUSTOMER_PHOTOS per order or request.
 */
export const MAX_CUSTOMER_PHOTOS = 10;
const PHOTO_MAX_BYTES = 10 * 1024 * 1024;

const parse = multer({
  storage: multer.memoryStorage(),
  defParamCharset: "utf8",
  limits: { fileSize: PHOTO_MAX_BYTES, files: 1, fields: 0, parts: 1 },
}).single("file");

export const receiveCustomerPhoto: RequestHandler = (req, res, next) => {
  parse(req, res, (error: unknown) => {
    if (!error) return next();
    if (error instanceof multer.MulterError && error.code === "LIMIT_FILE_SIZE") {
      return next(new AppError("PAYLOAD_TOO_LARGE", 413, "FILE_TOO_LARGE"));
    }
    next(AppError.badRequest("The photo could not be read."));
  });
};

/** The checked photo's stored name and type; refuses anything that is not a photo. */
export function customerPhoto(file: Express.Multer.File | undefined): { name: string; contentType: string; data: Buffer; bytes: number } {
  if (!file || file.size === 0) throw AppError.badRequest("Choose a photo.");
  const format = detectOfficeFile(file.buffer, file.originalname, ["jpg", "png", "webp"]);
  if (!format) throw AppError.unprocessable("Only photos (JPEG, PNG, WebP) can be added.", { field: "file" });
  return { name: officeFileName(file.originalname, format), contentType: format.contentType, data: file.buffer, bytes: file.size };
}

/**
 * A request can be sent without an account, so its photos are added with a
 * key handed back with the request: good for these quotes, for 30 minutes.
 */
const PHOTO_KEY_TTL_SECONDS = 30 * 60;

export async function issuePhotoKey(quoteIds: readonly string[]): Promise<string | null> {
  if (quoteIds.length === 0) return null;
  const key = randomBytes(24).toString("base64url");
  try {
    const batch = redis.multi();
    for (const id of quoteIds) batch.set(`quote-photos:${id}`, key, "EX", PHOTO_KEY_TTL_SECONDS);
    await batch.exec();
    return key;
  } catch {
    // Without Redis the photos can still come from a signed-in customer.
    return null;
  }
}

export async function photoKeyFits(quoteId: string, given: string | undefined): Promise<boolean> {
  if (!given) return false;
  const stored = await redis.get(`quote-photos:${quoteId}`).catch(() => null);
  if (!stored || stored.length !== given.length) return false;
  return timingSafeEqual(Buffer.from(stored), Buffer.from(given));
}

export function assertPhotoRoom(existing: number): void {
  if (existing >= MAX_CUSTOMER_PHOTOS) {
    throw AppError.unprocessable(`At most ${MAX_CUSTOMER_PHOTOS} photos can be added.`, { field: "file" });
  }
}
