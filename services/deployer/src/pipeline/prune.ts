import { rm } from "node:fs/promises";
import { join } from "node:path";
import { preMigrationBackupName } from "../db/backup.ts";
import { isReleaseId } from "../release-id.ts";
import { selectPrune, withoutReleases } from "../state.ts";
import type { PipelineDeps } from "./context.ts";

// Removes releases past RELEASES_KEEP with their logs and pre-migration backups. Returns the ids
// it removed.
export async function pruneReleases(deps: PipelineDeps): Promise<string[]> {
  const state = await deps.state.read();
  const running = deps.releases.ports();
  const selected = selectPrune(state.releases, deps.releasesKeep);
  // A release that still drains requests is left for the next run.
  const removable = selected.filter((id) => isReleaseId(id) && !running.has(id));

  for (const id of removable) {
    const { paths } = deps;
    const targets = [
      join(paths.releases, id),
      join(paths.deployLogs, `${id}.log`),
      join(paths.deployLogs, `${id}.log.1`),
      join(paths.releaseLogs, `${id}.log`),
      join(paths.releaseLogs, `${id}.log.1`),
      join(paths.backups, preMigrationBackupName(id)),
    ];
    for (const target of targets) await rm(target, { recursive: true, force: true });
  }

  await deps.state.update((current) => withoutReleases(current, removable));
  return removable;
}
