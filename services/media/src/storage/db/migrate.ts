import type { Database as SqliteDatabase } from "bun:sqlite";
import { fileURLToPath } from "node:url";
import { migrate } from "drizzle-orm/bun-sqlite/migrator";
import type { Database } from "./client.ts";

export const MIGRATIONS_FOLDER = fileURLToPath(new URL("../../../drizzle", import.meta.url));

/**
 * Applies the pending SQL migrations of a `drizzle/` folder.
 *
 * Foreign keys are off while the migrations run, as in the auth server: Drizzle
 * runs the files in one transaction, where the `PRAGMA foreign_keys=OFF` that
 * drizzle-kit writes for a table rebuild has no effect, and a later table with
 * a foreign key would lose its rows to the cascade of that rebuild. The
 * pragma only works outside a transaction, so it is set here.
 */
export function runMigrations(
  sqlite: SqliteDatabase,
  db: Database,
  migrationsFolder: string = MIGRATIONS_FOLDER,
): void {
  sqlite.run("PRAGMA foreign_keys = OFF");
  try {
    migrate(db, { migrationsFolder });
  } finally {
    sqlite.run("PRAGMA foreign_keys = ON");
  }
}
