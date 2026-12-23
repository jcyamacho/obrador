import { rm } from "node:fs/promises";
import { errorMessage } from "@/logging.ts";
import {
  activeRelease,
  findRelease,
  type ReleaseRecord,
  type StepName,
  withActivated,
  withFailed,
  withLastDeploy,
  withoutPending,
  withoutPendingUntil,
} from "@/state.ts";
import { backupBeforeMigration } from "./backup.ts";
import { archiveBuild, buildApp, removeBuild } from "./build.ts";
import { checkProductionVariables, runQualityGate } from "./check.ts";
import {
  buildArchive,
  type Emit,
  failureHint,
  note,
  type PipelineDeps,
  type Run,
  releaseDirectory,
  runStep,
  StepError,
} from "./context.ts";
import { waitHealthy } from "./health.ts";
import { installDependencies } from "./install.ts";
import { applyMigrations } from "./migrate.ts";
import { packageRelease } from "./package.ts";
import { pruneReleases } from "./prune.ts";
import { publishToRemote } from "./publish.ts";
import { assertCleanTree, exportCommit, resolveMain } from "./snapshot.ts";
import { startRelease } from "./start.ts";
import { restoreCurrent, switchTraffic } from "./switch.ts";

export const DRAIN_GRACE_MS = 10_000;

export type DeployRequest = {
  caller: string;
  // Set when an admin approved this commit; otherwise the current commit of main is deployed.
  sha?: string;
  // When the approved commit was requested. The deploy itself is the request otherwise.
  requestedAt?: string;
  signal?: AbortSignal;
};

export type DeployOutcome =
  | { ok: true; release: string }
  | { ok: false; release: string | null; step: StepName | null; message: string };

// What the deploy has changed so far. The failure path undoes exactly that.
export type Progress = {
  packaged: boolean;
  started: boolean;
  proxySwitched: boolean;
  migrations: string[];
};

async function buildRelease(
  run: Run,
  requireCleanTree: boolean,
  progress: Progress,
): Promise<void> {
  const { deps } = run;

  await runStep(run, "snapshot", async () => {
    if (requireCleanTree) await assertCleanTree(deps, run.signal);
    await exportCommit(run);
  });
  await runStep(run, "install", () => installDependencies(run));
  await runStep(run, "env", () => checkProductionVariables(run));
  await runStep(run, "check", () => runQualityGate(run));
  await runStep(run, "build", () => buildApp(run));

  await runStep(run, "package", async () => {
    await archiveBuild(run);
    progress.packaged = true;
    const createdAt = deps.clock.now().toISOString();
    await packageRelease({
      archive: buildArchive(deps.paths, run.id),
      releasesDir: deps.paths.releases,
      manifest: { id: run.id, createdAt },
    });
  });
}

// Steps 7 to 11 for a release directory that already exists. Also used for the seed release.
export async function rollOut(run: Run, progress: Progress): Promise<number> {
  const pending = await runStep(run, "backup", () => backupBeforeMigration(run));
  if (pending.length > 0) {
    await runStep(run, "migrate", () => applyMigrations(run, pending));
    progress.migrations = pending;
  }

  const port = await runStep(run, "start", async () => {
    progress.started = true;
    return startRelease(run);
  });
  await runStep(run, "health", () => waitHealthy(run, port));

  await runStep(run, "switch", async () => {
    progress.proxySwitched = true;
    await switchTraffic(run, port);
    const at = run.deps.clock.now().toISOString();
    await run.deps.state.update((state) =>
      withActivated(state, { id: run.id, port, at, migrations: progress.migrations }),
    );
  });
  return port;
}

export function newProgress(): Progress {
  return { packaged: false, started: false, proxySwitched: false, migrations: [] };
}

// Leaves production as it was before the deploy: the candidate is stopped, the proxy points at
// the release that was active, and the half-made release directory is gone.
export async function undo(
  run: Run,
  progress: Progress,
  previous: ReleaseRecord | undefined,
): Promise<void> {
  const { deps } = run;
  if (progress.started) await deps.releases.stop(run.id);
  if (progress.proxySwitched) {
    await deps.proxy.apply(previous?.port ?? null);
    await restoreCurrent(deps.paths, previous?.id);
  }
  if (progress.packaged) {
    await rm(releaseDirectory(deps.paths, run.id), { recursive: true, force: true });
  }
}

async function afterSwitch(run: Run, previousId: string | undefined): Promise<void> {
  const { deps } = run;
  if (previousId !== undefined && previousId !== run.id) {
    deps.releases.stopAfter(previousId, DRAIN_GRACE_MS);
  }

  run.emit({ type: "step", step: "prune", status: "start" });
  const tasks: Array<[string, () => Promise<unknown>]> = [
    ["Pruning old releases", () => pruneReleases(deps)],
    ["Removing the build directory", () => removeBuild(run)],
    ["Publishing to the git remote", () => publishToRemote(run)],
  ];
  // The release is live: a cleanup failure is logged and does not fail the deploy.
  for (const [label, task] of tasks) {
    try {
      await task();
    } catch (error) {
      note(run, "prune", `${label} failed: ${errorMessage(error)}`);
    }
  }
  run.emit({ type: "step", step: "prune", status: "done" });
}

function reportFailure(emit: Emit, step: StepName | null, message: string): void {
  emit({ type: "error", step, message, hint: failureHint(step) });
}

export async function runDeploy(
  deps: PipelineDeps,
  request: DeployRequest,
  emit: Emit,
): Promise<DeployOutcome> {
  let id: string;
  try {
    id = request.sha ?? (await resolveMain(deps, request.signal));
  } catch (error) {
    const message = errorMessage(error);
    reportFailure(emit, "snapshot", message);
    return { ok: false, release: null, step: "snapshot", message };
  }

  const before = await deps.state.read();
  const previous = activeRelease(before);
  if (previous?.id === id) {
    const message = `Release ${id} is already active. Commit a change to main before deploying.`;
    emit({
      type: "error",
      step: null,
      message,
      hint: "Run 'obrador status' to see the active release.",
    });
    return { ok: false, release: id, step: null, message };
  }

  const startedAt = deps.clock.now().toISOString();
  const log = deps.openDeployLog(id);
  const run: Run = { deps, id, emit, log, signal: request.signal };
  log.write(`\n=== deploy of ${id} requested by ${request.caller} at ${startedAt} ===\n`);
  await deps.state.update((state) =>
    withLastDeploy(withoutPending(state, id), { release: id, status: "running", startedAt }),
  );

  const progress = newProgress();
  try {
    await buildRelease(run, request.sha === undefined, progress);
    await rollOut(run, progress);
  } catch (error) {
    const step = error instanceof StepError ? error.step : null;
    const message = errorMessage(error);
    log.write(`!! failed at ${step ?? "an unknown step"}: ${message}\n`);

    await undo(run, progress, previous);
    await removeBuild(run).catch(() => undefined);

    const finishedAt = deps.clock.now().toISOString();
    // A failure before packaging leaves an older, still usable release of the same commit alone.
    const keepsOldRelease = !progress.packaged && findRelease(before, id)?.status === "healthy";
    await deps.state.update((state) => {
      const failed = {
        id,
        step: step ?? "snapshot",
        error: message,
        at: finishedAt,
        migrations: progress.migrations,
      };
      const recorded = keepsOldRelease ? state : withFailed(state, failed);
      const lastDeploy = {
        release: id,
        status: "failed" as const,
        startedAt,
        finishedAt,
        error: message,
      };
      return withLastDeploy(
        recorded,
        step === null ? lastDeploy : { ...lastDeploy, failedStep: step },
      );
    });
    await pruneReleases(deps).catch(() => undefined);

    reportFailure(emit, step, message);
    return { ok: false, release: id, step, message };
  }

  await afterSwitch(run, previous?.id);
  const finishedAt = deps.clock.now().toISOString();
  await deps.state.update((state) =>
    withLastDeploy(withoutPendingUntil(state, request.requestedAt ?? startedAt), {
      release: id,
      status: "succeeded",
      startedAt,
      finishedAt,
    }),
  );
  log.write(`=== release ${id} is live ===\n`);
  emit({ type: "done", release: id, pending: false, message: `Release ${id} is live.` });
  return { ok: true, release: id };
}
