import { migrate } from "drizzle-orm/bun-sqlite/migrator";
import type { openDatabase } from "./client.ts";

type AppDatabase = ReturnType<typeof openDatabase>;

/**
 * Applies the SQL files in `migrationsFolder` that the database has not recorded yet.
 *
 * Foreign keys are switched off for the run. To change an existing column, drizzle-kit rebuilds
 * the table: it copies the rows into a new table and drops the old one. With foreign keys on,
 * that drop deletes every row that references the table with `ON DELETE CASCADE`. The
 * `PRAGMA foreign_keys=OFF` line that drizzle-kit writes into the migration has no effect,
 * because SQLite ignores it inside the transaction the migrator opens.
 */
export function applyMigrations(db: AppDatabase, migrationsFolder: string): void {
  const sqlite = db.$client;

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
}
