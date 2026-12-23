import { join } from "node:path";
import { preMigrationBackupName } from "@/db/backup.ts";
import { note, type Run, releaseDirectory } from "./context.ts";

// Returns the tags of the pending migrations. The backup is taken only when there are some.
export async function backupBeforeMigration(run: Run): Promise<string[]> {
  const { deps } = run;
  const drizzleDir = join(releaseDirectory(deps.paths, run.id), "drizzle");
  await deps.database.ensure();
  const pending = await deps.database.pending(drizzleDir);

  if (pending.length === 0) {
    note(run, "backup", "No pending migrations; no backup needed.");
    return pending;
  }

  const name = preMigrationBackupName(run.id);
  note(run, "backup", `Pending migrations: ${pending.join(", ")}. Backing up to ${name}.`);
  await deps.database.backup(join(deps.paths.backups, name), run.signal);
  return pending;
}
