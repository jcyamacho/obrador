import { join } from "node:path";
import type { Paths } from "@/config.ts";
import type { ProdDatabase } from "@/db/prod.ts";
import type { GitMirror } from "@/git/mirror.ts";
import { errorMessage } from "@/logging.ts";
import { createLineSplitter, type LogSink, redact } from "@/logs.ts";
import type { ChildEnv } from "@/process/child-env.ts";
import type { ReleaseProcesses } from "@/process/releases.ts";
import type { ProcessRunner, RunSpec } from "@/process/runner.ts";
import type { TrafficProxy } from "@/proxy/traefik.ts";
import type { StateStore, StepName } from "@/state.ts";

export type DeployEvent =
  | { type: "step"; step: StepName; status: "start" | "done" }
  | { type: "log"; step: StepName; line: string }
  | { type: "done"; release: string; pending: boolean; message: string }
  | { type: "error"; step: StepName | null; message: string; hint: string };

export type Emit = (event: DeployEvent) => void;

export type PipelineClock = { now(): Date; sleep(ms: number): Promise<void> };

export type PipelineDeps = {
  paths: Paths;
  releasesKeep: number;
  healthTimeoutSeconds: number;
  pushEnabled: boolean;
  runner: ProcessRunner;
  childEnv: ChildEnv;
  database: ProdDatabase;
  releases: ReleaseProcesses;
  proxy: TrafficProxy;
  state: StateStore;
  // True when the release on that port answers GET /healthz with 200.
  probe(port: number): Promise<boolean>;
  portInUse(port: number): Promise<boolean>;
  mirror: GitMirror;
  clock: PipelineClock;
  openDeployLog(id: string): LogSink;
};

export type Run = {
  deps: PipelineDeps;
  id: string;
  emit: Emit;
  log: LogSink;
  // Aborts when an admin cancels the operation, with an Error as its reason. A step that already
  // changes what is live runs to its end.
  signal?: AbortSignal | undefined;
};

export class StepError extends Error {
  readonly step: StepName;

  constructor(step: StepName, message: string) {
    super(message);
    this.name = "StepError";
    this.step = step;
  }
}

export function buildDirectory(paths: Paths, id: string): string {
  return join(paths.builds, id);
}

export function buildArchive(paths: Paths, id: string): string {
  return join(paths.builds, `${id}.release.tar`);
}

export function releaseDirectory(paths: Paths, id: string): string {
  return join(paths.releases, id);
}

export function note(run: Run, step: StepName, line: string): void {
  run.log.write(`[${step}] ${line}\n`);
  run.emit({ type: "log", step, line });
}

export async function runStep<T>(run: Run, step: StepName, body: () => Promise<T>): Promise<T> {
  run.emit({ type: "step", step, status: "start" });
  run.log.write(`== ${step}\n`);

  try {
    run.signal?.throwIfAborted();
    const result = await body();
    run.emit({ type: "step", step, status: "done" });
    return result;
  } catch (error) {
    throw error instanceof StepError ? error : new StepError(step, errorMessage(error));
  }
}

export type ExecOptions = { secrets?: readonly string[] };

type Command = Omit<RunSpec, "onOutput" | "stdin" | "signal">;

// Runs a command, sends its output to the deploy log and fails the step on a non-zero exit.
export async function exec(
  run: Run,
  step: StepName,
  command: Command,
  options: ExecOptions = {},
): Promise<string> {
  const secrets = options.secrets ?? [];
  const lines = createLineSplitter((line) => note(run, step, redact(line, secrets)));

  const result = await run.deps.runner
    .run({ ...command, signal: run.signal, onOutput: (chunk) => lines.push(chunk) })
    .finally(() => lines.flush());

  if (result.code !== 0) {
    const shown = [command.command, ...command.args].join(" ");
    const outcome = result.signal ?? `code ${result.code}`;
    throw new StepError(step, `'${shown}' exited with ${outcome}.`);
  }
  return result.output;
}

const HINTS: Record<StepName, string> = {
  snapshot:
    "Commit or discard every change in /data/workspace, make sure branch main exists, then run 'obrador deploy' again.",
  install: "Run 'bun install' in the workspace, commit the updated bun.lock and deploy again.",
  env: "A production variable is missing or invalid. Compare 'obrador env list' with src/env.ts and ask an admin to set the value in the panel.",
  check: "Run 'bun run check' in the workspace, fix what it reports, commit and deploy again.",
  build: "Run 'bun run build' in the workspace, fix the error, commit and deploy again.",
  package:
    "The build must produce .output/server/index.mjs and drizzle/meta/_journal.json, with no links under drizzle/.",
  backup:
    "The deploy stopped before the migrations, so production is unchanged. Correct the cause in the error and deploy again.",
  migrate:
    "The migration failed and the previous release keeps serving. A new migration cannot fix it, because the failed one runs first. Revert its commit and the commits of the migrations after it, run 'obrador db reset-dev', correct the cause, generate the migrations again with 'bun run db:generate' and deploy. An admin can restore the pre-migration backup from the panel if the database changed.",
  start: "The release could not be started. Read 'obrador logs --deploy'.",
  health:
    "The new release did not answer GET /healthz with 200 in time and was stopped; the previous release keeps serving. Read 'obrador logs --release <sha>' for its output.",
  switch:
    "Traffic could not be switched; the previous release keeps serving. Read 'obrador logs --deploy'.",
  prune: "The release is live; only the cleanup failed. Read 'obrador logs --deploy'.",
};

export function failureHint(step: StepName | null): string {
  return step === null ? "Read 'obrador logs --deploy' for details." : HINTS[step];
}
