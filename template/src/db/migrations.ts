import { readFileSync } from "node:fs";
import { join } from "node:path";
import { migrate } from "drizzle-orm/bun-sqlite/migrator";
import { z } from "zod";
import type { AppDatabase } from "./client.ts";

// Drizzle records an applied migration by its `when`, and only the journal knows its name.
const journalSchema = z.object({
  entries: z.array(z.object({ tag: z.string(), when: z.number() })),
});

function recordedTimes(sqlite: AppDatabase["$client"]): Set<number> {
  const table = sqlite
    .query("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = '__drizzle_migrations'")
    .get();

  if (table === null) {
    return new Set();
  }

  const rows = sqlite
    .query<{ created_at: number }, []>("SELECT created_at FROM __drizzle_migrations")
    .all();

  return new Set(rows.map((row) => Number(row.created_at)));
}

/**
 * Applies the SQL files in `migrationsFolder` that the database has not recorded yet, and returns
 * the names of those files, without `.sql`.
 *
 * Foreign keys are switched off for the run. To change an existing column, drizzle-kit rebuilds
 * the table: it copies the rows into a new table and drops the old one. With foreign keys on,
 * that drop deletes every row that references the table with `ON DELETE CASCADE`. The
 * `PRAGMA foreign_keys=OFF` line that drizzle-kit writes into the migration has no effect,
 * because SQLite ignores it inside the transaction the migrator opens.
 */
export function applyMigrations(db: AppDatabase, migrationsFolder: string): string[] {
  const sqlite = db.$client;
  const before = recordedTimes(sqlite);

  sqlite.run("PRAGMA foreign_keys = OFF");

  try {
    migrate(db, { migrationsFolder });
  } finally {
    sqlite.run("PRAGMA foreign_keys = ON");
  }

  const broken = sqlite.query("PRAGMA foreign_key_check").all();

  if (broken.length > 0) {
    throw new Error(
      `The migrations were applied, but ${broken.length} rows now reference a row that does not exist.`,
    );
  }

  const after = recordedTimes(sqlite);
  const journal = readFileSync(join(migrationsFolder, "meta", "_journal.json"), "utf8");
  const { entries } = journalSchema.parse(JSON.parse(journal));

  return entries.filter(({ when }) => after.has(when) && !before.has(when)).map(({ tag }) => tag);
}
