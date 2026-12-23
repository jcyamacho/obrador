import { existsSync } from "node:fs";
import { rm } from "node:fs/promises";
import { errorMessage, moduleLogger } from "./logging.ts";
import { type PipelineDeps, type Run, releaseDirectory } from "./pipeline/context.ts";
import { newProgress, rollOut, undo } from "./pipeline/deploy.ts";
import { installSeedRelease } from "./pipeline/package.ts";
import { startRelease } from "./pipeline/start.ts";
import { readCurrent } from "./pipeline/switch.ts";
import type { Preview } from "./process/preview.ts";
import { SEED_RELEASE_ID } from "./release-id.ts";
import { type State, withActivated, withInterruptedDeploy } from "./state.ts";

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

// On a full disk the state cannot be written. The website must start all the same.
async function recordIfPossible(
  pipeline: PipelineDeps,
  change: (state: State) => State,
): Promise<void> {
  try {
    await pipeline.state.update(change);
  } catch (error) {
    log.error("The release records could not be updated: {message}", {
      message: errorMessage(error),
    });
  }
}

// Starts the release that /data/current points at. It does not wait for the health check:
// Traefik shows the maintenance page until the release answers.
async function startCurrent(pipeline: PipelineDeps, id: string): Promise<void> {
  const run = runFor(pipeline, id);
  const port = await startRelease(run);
  await pipeline.proxy.apply(port);
  const at = pipeline.clock.now().toISOString();
  await recordIfPossible(pipeline, (state) => withActivated(state, { id, port, at }));
  log.info("Started release {id} on port {port}", { id, port });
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
}

export async function boot(deps: BootDeps): Promise<void> {
  const { pipeline } = deps;
  await rm(deps.lockFile, { force: true });
  const now = pipeline.clock.now().toISOString();
  await recordIfPossible(pipeline, (state) => withInterruptedDeploy(state, now));
  await pipeline.runner.stopAllOf("app");

  try {
    const current = await readCurrent(pipeline.paths);
    const usable = current !== null && existsSync(releaseDirectory(pipeline.paths, current));
    if (usable) await startCurrent(pipeline, current);
    else await installSeed(deps);
  } catch (error) {
    // The agent and the panel must stay reachable when the app cannot start.
    log.error("No release could be started: {message}", { message: errorMessage(error) });
  }

  // A preview that an admin stopped in the panel stays stopped across restarts.
  if (!existsSync(pipeline.paths.previewStopFile)) deps.preview.start();
}
