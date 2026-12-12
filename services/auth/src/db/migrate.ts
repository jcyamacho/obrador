import type { Database as SqliteDatabase } from "bun:sqlite";
import { fileURLToPath } from "node:url";
import { migrate } from "drizzle-orm/bun-sqlite/migrator";
import { moduleLogger } from "../logging.ts";
import type { Database } from "./client.ts";

const log = moduleLogger("migrate");

export const MIGRATIONS_FOLDER = fileURLToPath(new URL("../../drizzle", import.meta.url));

export type OrphanCount = { table: string; rows: number };

function countByTable(violations: unknown[]): OrphanCount[] {
  const counts = new Map<string, number>();
  for (const violation of violations) {
    const table =
      typeof violation === "object" && violation !== null && "table" in violation
        ? String(violation.table)
        : "unknown";
    counts.set(table, (counts.get(table) ?? 0) + 1);
  }
  return [...counts].map(([table, rows]) => ({ table, rows }));
}

/**
 * Applies the pending SQL migrations of a `drizzle/` folder and returns the
 * rows that fail the foreign key check afterwards, counted by table.
 *
 * Foreign keys are off while the migrations run. Drizzle runs the files inside
 * one transaction, where the `PRAGMA foreign_keys=OFF` that drizzle-kit writes
 * for a table rebuild has no effect; with foreign keys on, the `DROP TABLE` of
 * that rebuild would cascade and delete every child row, such as all sessions
 * and accounts when the user table is rebuilt. The pragma only works outside a
 * transaction, so it is set here.
 *
 * Orphan rows are logged and do not stop the start: an orphan session or
 * account does not keep the auth server from working, and a server that stays
 * down would lock the admin out.
 */
export function runMigrations(
  sqlite: SqliteDatabase,
  db: Database,
  migrationsFolder: string = MIGRATIONS_FOLDER,
): OrphanCount[] {
  sqlite.run("PRAGMA foreign_keys = OFF");
  try {
    migrate(db, { migrationsFolder });

    const violations = sqlite.query("PRAGMA foreign_key_check").all();
    const orphans = countByTable(violations);
    if (orphans.length > 0) {
      const summary = orphans.map(({ table, rows }) => `${table}: ${rows}`).join(", ");
      log.error(
        "The database fails the foreign key check: rows that reference a missing parent, by table: {summary}",
        { summary },
      );
    }
    return orphans;
  } finally {
    sqlite.run("PRAGMA foreign_keys = ON");
  }
}
