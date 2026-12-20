import { durationToMs } from "@mon/auth";
import { env } from "@mon/config";

import { logger } from "./logger.js";
import { redis } from "./redis.js";

/**
 * Sessions ended on purpose — signed out, password changed, every session
 * revoked — whose access tokens have not expired yet.
 *
 * Access tokens are stateless and live for JWT_ACCESS_TTL. Revoking the
 * refresh token stops new ones being minted, but the one already issued kept
 * working until it expired: a copy taken from a shared computer or a log
 * outlived the sign-out. The session id (`sid` claim) is noted here for exactly
 * that lifetime, and `requireAuth` refuses tokens that carry it.
 *
 * Redis is only consulted, never required: if it does not answer within
 * LOOKUP_TIMEOUT_MS the token is accepted as before, so a Redis outage cannot
 * sign everybody out of the site.
 */

const PREFIX = "auth:ended:";
const LOOKUP_TIMEOUT_MS = 250;

export async function endSessions(sessionIds: readonly string[]): Promise<void> {
  if (sessionIds.length === 0) return;
  const ttlSeconds = Math.ceil(durationToMs(env.JWT_ACCESS_TTL) / 1000);
  const batch = redis.multi();
  for (const id of sessionIds) batch.set(`${PREFIX}${id}`, "1", "EX", ttlSeconds);
  await batch.exec().catch((error: unknown) => logger.warn({ err: error }, "Could not record ended sessions"));
}

export async function isSessionEnded(sessionId: string): Promise<boolean> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), LOOKUP_TIMEOUT_MS);
  });
  try {
    const found = await Promise.race([redis.exists(`${PREFIX}${sessionId}`), timeout]);
    return found === 1;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}
