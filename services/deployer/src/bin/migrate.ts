import { applyMigrations } from "../db/migrations.ts";

// Applies a release's migrations to the production database. The deployer starts this as user
// `app`: the SQL is agent-written and must not run with the deployer's permissions.

async function main(): Promise<void> {
  const [database, drizzleDir] = process.argv.slice(2);
  if (database === undefined || drizzleDir === undefined) {
    throw new Error("Usage: migrate.ts <database file> <drizzle directory>");
  }

  const result = await applyMigrations(database, drizzleDir);
  process.stdout.write("Migrations applied.\n");
  if (result.foreignKeyViolations > 0) {
    process.stdout.write(
      `Warning: ${result.foreignKeyViolations} row(s) now break a foreign key. Run 'PRAGMA foreign_key_check' to list them.\n`,
    );
  }
}

main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : String(error);
  const cause = error instanceof Error && error.cause instanceof Error ? error.cause.message : "";
  process.stderr.write(`Migration failed: ${message}${cause === "" ? "" : ` (${cause})`}\n`);
  process.exit(1);
});
