import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

import { sql } from "drizzle-orm";

import { db } from "./client.js";

interface Journal {
  entries: Array<{ tag: string; when: number }>;
}

/**
 * The migrations in `drizzle/` that this database has not applied yet.
 *
 * Drizzle applies, in order, every migration newer than the last one it
 * recorded, so "pending" is every journal entry after that timestamp. Code
 * that runs against a database a migration behind fails only where it meets
 * the missing table or column, with an error that says nothing about
 * migrations, so the API asks once at startup and says so plainly.
 *
 * Returns null when it cannot tell (no journal next to the build, no access
 * to drizzle's bookkeeping table) rather than guessing.
 */
export async function pendingMigrations(): Promise<string[] | null> {
  let journal: Journal;
  try {
    const path = fileURLToPath(new URL("../drizzle/meta/_journal.json", import.meta.url));
    journal = JSON.parse(await readFile(path, "utf8")) as Journal;
  } catch {
    return null;
  }

  try {
    const rows = await db.execute<{ last: string | null }>(
      sql`SELECT max(created_at)::text AS last FROM drizzle.__drizzle_migrations`,
    );
    const last = Number(rows[0]?.last ?? 0);
    return journal.entries.filter((entry) => entry.when > last).map((entry) => entry.tag);
  } catch {
    return null;
  }
}
