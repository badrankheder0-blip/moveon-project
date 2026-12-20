/**
 * The Postgres error behind a failed query.
 *
 * postgres.js throws the server's error directly; drizzle-orm (from 0.44)
 * wraps it in a `DrizzleQueryError` whose `cause` is that error. Code that
 * reacts to a specific SQLSTATE ("23505" unique violation, …) reads it through
 * here so it works with either shape.
 */
export interface PostgresError {
  code: string;
  constraint_name?: string;
  detail?: string;
}

export function postgresError(error: unknown): PostgresError | null {
  for (let current = error, depth = 0; current && depth < 3; depth += 1) {
    const candidate = current as { code?: unknown; cause?: unknown };
    // SQLSTATEs are five characters; Node's own codes ("ENOENT") are not.
    if (typeof candidate.code === "string" && /^[0-9A-Z]{5}$/.test(candidate.code)) {
      return candidate as PostgresError;
    }
    current = candidate.cause;
  }
  return null;
}

/** The SQLSTATE of a failed query, or null when the error is not from Postgres. */
export function sqlState(error: unknown): string | null {
  return postgresError(error)?.code ?? null;
}
