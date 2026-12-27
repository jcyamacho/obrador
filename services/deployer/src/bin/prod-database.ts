import { appliedMigrations } from "@/db/migrations.ts";
import { ensureDatabaseFile, snapshotDatabase } from "@/db/sqlite.ts";

// Opens the production database for the deployer, which starts this as user `app`. The app owns
// the directory, so it can put a symbolic link to another database in place of the file. As
// `app`, the link leads only to what the app can read by itself.

const USAGE = "Usage: prod-database.ts ensure|applied-migrations <file> | snapshot <file> <target>";

async function main(): Promise<void> {
  const [action, database, target] = process.argv.slice(2);
  if (database === undefined) throw new Error(USAGE);

  if (action === "ensure") {
    await ensureDatabaseFile(database);
  } else if (action === "applied-migrations") {
    const applied = await appliedMigrations(database);
    process.stdout.write(JSON.stringify(applied));
  } else if (action === "snapshot" && target !== undefined) {
    snapshotDatabase(database, target);
  } else {
    throw new Error(USAGE);
  }
}

main().catch((error: unknown) => {
  process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
  process.exit(1);
});
