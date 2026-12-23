import { join } from "node:path";
import { note, type Run, releaseDirectory } from "./context.ts";

// Reads the SQL from the release copy, never from the build directory.
export async function applyMigrations(run: Run, pending: readonly string[]): Promise<void> {
  const drizzleDir = join(releaseDirectory(run.deps.paths, run.id), "drizzle");
  const output = await run.deps.database.migrate(drizzleDir, run.signal);
  if (output !== "") note(run, "migrate", output);
  note(run, "migrate", `Applied ${pending.length} migration(s) to the production database.`);
}
