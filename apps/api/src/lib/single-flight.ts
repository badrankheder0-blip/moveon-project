import { randomUUID } from "node:crypto";

import { AppError } from "./errors.js";
import { logger } from "./logger.js";
import { redis } from "./redis.js";

/**
 * Runs `work` unless the same action is already running for the same thing.
 *
 * For actions with an effect outside the database — an email that cannot be
 * unsent — a double click or a retry on a slow line would otherwise do it
 * twice. The second call gets 409 while the first is still running; once the
 * first has finished, doing it again on purpose (re-sending an invoice) works.
 *
 * The lock lives in Redis with a timeout, so a crash cannot leave it held.
 * If Redis does not answer, the work runs anyway: a duplicate email is the
 * lesser failure than an office that cannot send invoices.
 */
export async function singleFlight<T>(key: string, work: () => Promise<T>, holdSeconds = 120): Promise<T> {
  const lockKey = `single-flight:${key}`;
  const owner = randomUUID();
  const acquired = await redis
    .set(lockKey, owner, "EX", holdSeconds, "NX")
    .then((answer) => answer === "OK")
    .catch((error: unknown) => {
      logger.warn({ err: error, key }, "single-flight lock unavailable; running without it");
      return null;
    });

  if (acquired === false) {
    throw AppError.conflict("CONFLICT", "This is already being done. Please wait a moment.");
  }

  try {
    return await work();
  } finally {
    if (acquired) {
      // Release only our own lock, in case it expired and someone else took it.
      await redis
        .eval("if redis.call('get', KEYS[1]) == ARGV[1] then return redis.call('del', KEYS[1]) else return 0 end", 1, lockKey, owner)
        .catch(() => undefined);
    }
  }
}
