import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openDatabase } from "@/db/client.ts";
import { runMigrations } from "@/db/migrate.ts";

/** For tests: a migrated database in a temporary file. `close` deletes it. */
export async function openTestDatabase() {
  const directory = await mkdtemp(join(tmpdir(), "obrador-auth-"));
  const path = join(directory, "auth.db");
  const { sqlite, db } = openDatabase(path);
  runMigrations(sqlite, db);

  const close = async () => {
    sqlite.close();
    await rm(directory, { recursive: true, force: true });
  };
  return { path, sqlite, db, close };
}
