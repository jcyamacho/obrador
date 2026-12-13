import { Database as SqliteDatabase } from "bun:sqlite";
import { type BunSQLiteDatabase, drizzle } from "drizzle-orm/bun-sqlite";
import * as schema from "./schema.ts";

export type Database = BunSQLiteDatabase<typeof schema>;

const BUSY_TIMEOUT_MS = 5000;

/**
 * Opens the SQLite file, creating it when it is missing, and sets the three
 * pragmas the appliance requires: WAL, a busy timeout and foreign keys. The
 * process uses this one connection, so they hold for every statement and
 * transaction.
 */
export function openDatabase(path: string): { sqlite: SqliteDatabase; db: Database } {
  const sqlite = new SqliteDatabase(path, { create: true, readwrite: true });

  const journal = sqlite.query("PRAGMA journal_mode = WAL").get();
  const journalMode: unknown =
    typeof journal === "object" && journal !== null && "journal_mode" in journal
      ? journal.journal_mode
      : undefined;
  if (journalMode !== "wal") {
    sqlite.close();
    throw new Error(`The database stayed in journal mode "${String(journalMode)}" instead of WAL`);
  }
  sqlite.run(`PRAGMA busy_timeout = ${BUSY_TIMEOUT_MS}`);
  sqlite.run("PRAGMA foreign_keys = ON");

  const db = drizzle(sqlite, { schema });
  return { sqlite, db };
}
