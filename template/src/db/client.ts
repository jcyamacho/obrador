import { Database } from "bun:sqlite";
import { fileURLToPath } from "node:url";
import { drizzle } from "drizzle-orm/bun-sqlite";
import * as schema from "./schema.ts";

const busyTimeoutMs = 5000;

/**
 * The file path behind a `file:` URL: `file:/data/app.db`, `file:///data/app.db` and the
 * relative `file:app.db` are all accepted.
 */
export function databasePath(url: string): string {
  const path = url.slice("file:".length);
  return path.startsWith("//") ? fileURLToPath(url) : path;
}

/**
 * Opens the SQLite file behind a `file:` URL and creates it when it does not exist.
 *
 * Several processes use the same file at once (two releases during a deploy, the deployer for
 * migrations and backups), so the connection uses write-ahead logging, waits for a lock instead
 * of failing at once, and enforces foreign keys. A process has one connection, so the settings
 * hold for every statement and every transaction.
 */
export function openDatabase(url: string) {
  const sqlite = new Database(databasePath(url));

  sqlite.run("PRAGMA journal_mode = WAL");
  sqlite.run(`PRAGMA busy_timeout = ${busyTimeoutMs}`);
  sqlite.run("PRAGMA foreign_keys = ON");

  return drizzle(sqlite, { schema });
}

export type AppDatabase = ReturnType<typeof openDatabase>;
