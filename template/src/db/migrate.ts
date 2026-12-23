import { openDatabase } from "./client.ts";
import { applyMigrations } from "./migrations.ts";

// Applies the SQL files in drizzle/ that the database has not recorded yet, and creates the
// database file when it does not exist. It is for the development database: in production the
// deployer applies the same files before it starts a release. Only DATABASE_URL is needed, so
// it does not go through src/env.ts.
const databaseUrl = process.env.DATABASE_URL;

if (!databaseUrl) {
  throw new Error("DATABASE_URL is not set.");
}

const db = openDatabase(databaseUrl);

const applied = applyMigrations(db, "./drizzle");
db.$client.close();

console.log(
  applied.length === 0
    ? "No pending migrations. The database is up to date."
    : `Applied: ${applied.join(", ")}. The database is up to date.`,
);
