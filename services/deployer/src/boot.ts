import { existsSync } from "node:fs";
import { rm } from "node:fs/promises";
import { errorMessage, moduleLogger } from "./logging.ts";
import type { PipelineDeps, Run } from "./pipeline/context.ts";
import { newProgress, rollOut, undo } from "./pipeline/deploy.ts";
import { installSeedRelease } from "./pipeline/package.ts";
import { installedCurrent, recordIfPossible, serveRelease } from "./pipeline/serve.ts";
import type { Preview } from "./process/preview.ts";
import { SEED_RELEASE_ID } from "./release-id.ts";
import { withInterruptedDeploy } from "./state.ts";

const log = moduleLogger("boot");

export type BootDeps = {
  pipeline: PipelineDeps;
  seedRelease: string;
  lockFile: string;
  preview: Preview;
};

function runFor(pipeline: PipelineDeps, id: string): Run {
  return { deps: pipeline, id, emit: () => undefined, log: pipeline.openDeployLog(id) };
}

// A new installation has no release: the one built into the image goes through the same
// backup, migrate, start, health and switch steps as a deploy.
async function installSeed(deps: BootDeps): Promise<void> {
  const { pipeline } = deps;
  const run = runFor(pipeline, SEED_RELEASE_ID);
  const createdAt = pipeline.clock.now().toISOString();
  run.log.write(`\n=== installing the seed release at ${createdAt} ===\n`);

  await installSeedRelease(deps.seedRelease, pipeline.paths.releases, {
    id: SEED_RELEASE_ID,
    createdAt,
  });
  const progress = { ...newProgress(), packaged: true };
  try {
    await rollOut(run, progress);
    log.info("The seed release is live");
  } catch (error) {
    run.log.write(`!! seed release failed: ${errorMessage(error)}\n`);
    await undo(run, progress, undefined);
    throw error;
  }

  // Only the diff of the first approval needs it, so the website stays live without it.
  try {
    await pipeline.mirror.importSeed();
  } catch (error) {
    log.error("The commit of the seed release could not be stored: {message}", {
      message: errorMessage(error),
    });
  }
}

export async function boot(deps: BootDeps): Promise<void> {
  const { pipeline } = deps;
  await rm(deps.lockFile, { force: true });
  const now = pipeline.clock.now().toISOString();
  await recordIfPossible(pipeline, (state) => withInterruptedDeploy(state, now));
  await pipeline.runner.stopAllOf("app");

  try {
    const current = await installedCurrent(pipeline);
    if (current === null) await installSeed(deps);
    else await serveRelease(pipeline, current);
  } catch (error) {
    // The agent and the panel must stay reachable when the app cannot start.
    log.error("No release could be started: {message}", { message: errorMessage(error) });
  }

  // A preview that an admin stopped in the panel stays stopped across restarts.
  if (!existsSync(pipeline.paths.previewStopFile)) deps.preview.start();
}
