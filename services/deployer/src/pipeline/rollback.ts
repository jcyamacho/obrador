import { existsSync } from "node:fs";
import { errorMessage } from "@/logging.ts";
import { activeRelease, rollbackTarget, withActivated } from "@/state.ts";
import { type PipelineDeps, type Run, releaseDirectory, runStep } from "./context.ts";
import { DRAIN_GRACE_MS } from "./deploy.ts";
import { waitHealthy } from "./health.ts";
import { startRelease } from "./start.ts";
import { restoreCurrent, switchTraffic } from "./switch.ts";

export type RollbackOutcome = { ok: true; release: string } | { ok: false; message: string };

// Changes code, not data: no migration runs and nothing is restored.
export async function runRollback(
  deps: PipelineDeps,
  request: { release: string | undefined; caller: string; signal?: AbortSignal },
): Promise<RollbackOutcome> {
  const state = await deps.state.read();
  const choice = rollbackTarget(state, request.release);
  if (!choice.ok) return choice;

  const id = choice.id;
  if (!existsSync(releaseDirectory(deps.paths, id))) {
    return { ok: false, message: `The files of release ${id} are gone; it cannot be started.` };
  }

  const previous = activeRelease(state);
  const log = deps.openDeployLog(id);
  const run: Run = { deps, id, emit: () => undefined, log, signal: request.signal };
  const at = deps.clock.now().toISOString();
  log.write(`\n=== rollback to ${id} requested by ${request.caller} at ${at} ===\n`);

  let started = false;
  let switched = false;
  try {
    const port = await runStep(run, "start", async () => {
      started = true;
      return startRelease(run);
    });
    await runStep(run, "health", () => waitHealthy(run, port));
    await runStep(run, "switch", async () => {
      switched = true;
      await switchTraffic(run, port);
      await deps.state.update((current) => withActivated(current, { id, port, at }));
    });
  } catch (error) {
    const message = errorMessage(error);
    log.write(`!! rollback failed: ${message}\n`);
    if (started) await deps.releases.stop(id);
    if (switched) {
      await deps.proxy.apply(previous?.port ?? null);
      await restoreCurrent(deps.paths, previous?.id);
    }
    return {
      ok: false,
      message: `Rollback to ${id} failed and the active release was left in place: ${message}`,
    };
  }

  if (previous !== undefined) deps.releases.stopAfter(previous.id, DRAIN_GRACE_MS);
  log.write(`=== release ${id} is live again ===\n`);
  return { ok: true, release: id };
}
