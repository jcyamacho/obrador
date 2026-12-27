import type { ReplacedData } from "@/db/prod.ts";
import type { PipelineDeps } from "./context.ts";
import { installedCurrent, serveRelease } from "./serve.ts";

// Replaces the production database with a backup file and starts the current release on it, also
// when no release was running because the replaced database was damaged.
export async function restoreProduction(deps: PipelineDeps, backup: string): Promise<ReplacedData> {
  return deps.database.restore({
    backup,
    now: deps.clock.now(),
    stopReleases: async () => {
      await deps.releases.stopAll();
      // Also what a release started by itself and left running.
      await deps.runner.stopAllOf("app");
    },
    startRelease: async () => {
      const current = await installedCurrent(deps);
      if (current !== null) await serveRelease(deps, current);
    },
  });
}
