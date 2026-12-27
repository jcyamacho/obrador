import { existsSync } from "node:fs";
import { errorMessage, moduleLogger } from "@/logging.ts";
import { type State, withActivated } from "@/state.ts";
import { type PipelineDeps, type Run, releaseDirectory } from "./context.ts";
import { startRelease } from "./start.ts";
import { readCurrent } from "./switch.ts";

const log = moduleLogger("serve");

// On a full disk the state cannot be written. The website must start all the same.
export async function recordIfPossible(
  deps: PipelineDeps,
  change: (state: State) => State,
): Promise<void> {
  try {
    await deps.state.update(change);
  } catch (error) {
    log.error("The release records could not be updated: {message}", {
      message: errorMessage(error),
    });
  }
}

// The release that /data/current points at, or null when there is none or its files are gone.
export async function installedCurrent(deps: PipelineDeps): Promise<string | null> {
  const current = await readCurrent(deps.paths);
  const usable = current !== null && existsSync(releaseDirectory(deps.paths, current));
  return usable ? current : null;
}

// Starts a release that is already installed and sends the traffic to it. If it is running, it
// starts again. It does not wait for the health check: Traefik shows the maintenance page until
// the release answers.
export async function serveRelease(deps: PipelineDeps, id: string): Promise<void> {
  const run: Run = { deps, id, emit: () => undefined, log: deps.openDeployLog(id) };
  const port = await startRelease(run);
  await deps.proxy.apply(port);

  const at = deps.clock.now().toISOString();
  await recordIfPossible(deps, (state) => withActivated(state, { id, port, at }));
  log.info("Started release {id} on port {port}", { id, port });
}
