import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { drizzle } from "drizzle-orm/bun-sqlite";
import { migrate } from "drizzle-orm/bun-sqlite/migrator";
import { z } from "zod";
import { withDatabase } from "./sqlite.ts";

// A tag becomes a file name (`<tag>.sql`) inside the migrator, so it must not contain a path.
const journalSchema = z.object({
  entries: z.array(
    z.object({
      idx: z.number().int(),
      when: z.number().int().nonnegative(),
      tag: z.string().regex(/^[A-Za-z0-9_-]+$/, "a migration tag uses letters, digits, _ and -"),
    }),
  ),
});

export type JournalEntry = z.infer<typeof journalSchema>["entries"][number];

export class JournalError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "JournalError";
  }
}

export function parseJournal(text: string): JournalEntry[] {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    throw new JournalError("drizzle/meta/_journal.json is not valid JSON.");
  }

  const parsed = journalSchema.safeParse(json);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    throw new JournalError(`drizzle/meta/_journal.json is invalid: ${issue?.message ?? "unknown"}`);
  }
  return parsed.data.entries;
}

// Mirrors the rule of drizzle's migrator: it applies every entry whose timestamp is newer than
// the newest row of the migrations table. Using the same rule guarantees that a backup exists
// whenever the migrator is about to change something.
export function pendingMigrations(
  journal: readonly JournalEntry[],
  applied: readonly number[],
): JournalEntry[] {
  const newest = Math.max(...applied);
  return journal.filter((entry) => entry.when > newest);
}

// The entries that the migrator would never apply, because a newer one already was. This happens
// when a migration is generated on a branch and merged after a newer one was published.
export function skippedMigrations(
  journal: readonly JournalEntry[],
  applied: readonly number[],
): JournalEntry[] {
  const newest = Math.max(...applied);
  return journal.filter((entry) => entry.when < newest && !applied.includes(entry.when));
}

export function skippedMessage(skipped: readonly JournalEntry[]): string {
  const tags = skipped.map((entry) => entry.tag).join(", ");
  return `The production database never applied these migrations, and it would skip them because it already has a newer one: ${tags}. Revert the commits that added them, run 'obrador db reset-dev', make the same schema changes again, generate their migrations with 'bun run db:generate' and deploy.`;
}

export async function readJournal(drizzleDir: string): Promise<JournalEntry[]> {
  const text = await readFile(join(drizzleDir, "meta", "_journal.json"), "utf8");
  return parseJournal(text);
}

// Timestamps of the applied migrations.
export async function appliedMigrations(database: string): Promise<number[]> {
  if (!existsSync(database)) return [];

  return withDatabase(database, (connection) => {
    const table = connection
      .query("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = '__drizzle_migrations'")
      .values();
    if (table.length === 0) return [];

    const rows = connection.query("SELECT created_at FROM __drizzle_migrations").values();
    return rows.map((row) => Number(row[0]));
  });
}

// Number of rows that break a foreign key, as `PRAGMA foreign_key_check` reports them.
export type MigrationResult = { foreignKeyViolations: number };

// Runs drizzle's bun-sqlite migrator, which applies all pending migrations in one transaction.
// The SQL is agent-written: call this only in a process of user `app` (see src/bin/migrate.ts).
export async function applyMigrations(
  database: string,
  drizzleDir: string,
): Promise<MigrationResult> {
  // Validates the tags right before the migrator turns them into file names.
  await readJournal(drizzleDir);

  return withDatabase(database, (connection) => {
    // drizzle-kit rebuilds a table by copying it, dropping the old one and renaming the copy,
    // and writes `PRAGMA foreign_keys=OFF` in front. The migrator runs the file inside a
    // transaction, where that pragma does nothing. With enforcement on, the DROP would delete
    // the rows of every table that references the old one with ON DELETE CASCADE. So the
    // enforcement is switched off here, before the transaction starts.
    connection.run("PRAGMA foreign_keys = OFF");
    migrate(drizzle(connection), { migrationsFolder: drizzleDir });

    const violations = connection.query("PRAGMA foreign_key_check").values();
    return { foreignKeyViolations: violations.length };
  });
}
