import { env, isProduction } from "@mon/config";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";

import * as schema from "./schema/index.js";

/**
 * Postgres connection pool.
 *
 * `max` is deliberately modest: each API instance holds its own pool, and
 * Postgres handles far fewer concurrent connections well than most people
 * assume. Raise it only alongside a connection pooler such as PgBouncer.
 */
const queryClient = postgres(env.DATABASE_URL, {
  max: env.DATABASE_POOL_MAX ?? (isProduction ? 20 : 5),
  idle_timeout: 30,
  connect_timeout: 10,
  // Server-side safety nets. A request that stalls inside a transaction must
  // not hold its connection forever: if every pooled connection is held, the
  // whole API stops answering. Postgres ends such sessions itself, the request
  // fails with a 500 and the connection returns to the pool.
  connection: {
    statement_timeout: 15_000,
    idle_in_transaction_session_timeout: 30_000,
  },
  // Calendar dates must come back as plain "YYYY-MM-DD" strings, never as
  // JS Date objects — converting a date to a Date and back through UTC is
  // exactly the bug this rewrite exists to eliminate.
  types: {
    date: {
      to: 1082,
      from: [1082],
      serialize: (value: string) => value,
      parse: (value: string) => value,
    },
  },
});

export const db = drizzle(queryClient, { schema, logger: !isProduction });

export type Database = typeof db;
/** The handle a `db.transaction(async (tx) => …)` callback receives. */
export type Tx = Parameters<Parameters<Database["transaction"]>[0]>[0];
/**
 * Either the pool or an open transaction. A helper that reads the database
 * and may be called from inside a transaction takes one of these: reading
 * through the global pool there would wait for a second connection while
 * holding the first, and enough concurrent requests doing that deadlock the
 * pool.
 */
export type Executor = Database | Tx;

export function listenForAudit(callback: () => void) {
  return queryClient.listen("mon_audit_changed", callback);
}

/** Closes the pool. Call from the API's graceful-shutdown handler. */
export async function closeDatabase(): Promise<void> {
  await queryClient.end({ timeout: 5 });
}

/**
 * Readiness probe used by GET /health/ready. Gives up after `timeoutMs`: a
 * pool with every connection held never answers, and a probe that waits
 * forever would report nothing at all instead of "not ready".
 */
export async function pingDatabase(timeoutMs = 2_000): Promise<boolean> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<false>((resolve) => {
    timer = setTimeout(() => resolve(false), timeoutMs);
  });
  try {
    return await Promise.race([queryClient`SELECT 1`.then(() => true), timeout]);
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}
