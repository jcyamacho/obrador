import type { LogSink } from "../logs.ts";
import type { CommandSpec, ProcessHandle, ProcessRunner } from "./runner.ts";

const BASE_DELAY_MS = 1000;
const MAX_DELAY_MS = 30_000;
const STABLE_AFTER_MS = 60_000;
const STOP_GRACE_MS = 10_000;

export function backoffDelay(attempt: number): number {
  const exponent = Math.min(Math.max(attempt, 0), 10);
  return Math.min(BASE_DELAY_MS * 2 ** exponent, MAX_DELAY_MS);
}

export type SupervisorStatus = {
  state: "stopped" | "starting" | "running" | "waiting";
  pid: number | null;
  restarts: number;
  lastExit: string | null;
};

export type Clock = { now(): number; sleep(ms: number, signal?: AbortSignal): Promise<void> };

export const systemClock: Clock = {
  now: () => Date.now(),
  sleep: (ms, signal) =>
    new Promise((resolve) => {
      const timer = setTimeout(resolve, ms);
      signal?.addEventListener("abort", () => {
        clearTimeout(timer);
        resolve();
      });
    }),
};

export type Phase = CommandSpec & { onSuccess?: () => Promise<void> };

export type SupervisorOptions = {
  name: string;
  runner: ProcessRunner;
  // Commands of one launch. All but the last must exit with 0; the last one is the long-running
  // process. The list is rebuilt for every launch so it can react to what changed on disk.
  phases(): Promise<Phase[]>;
  log: LogSink;
  clock?: Clock;
};

export interface Supervisor {
  start(): void;
  stop(): Promise<void>;
  status(): SupervisorStatus;
}

export function createSupervisor(options: SupervisorOptions): Supervisor {
  const clock = options.clock ?? systemClock;
  let status: SupervisorStatus = { state: "stopped", pid: null, restarts: 0, lastExit: null };
  let current: ProcessHandle | null = null;
  let abort: AbortController | null = null;
  let loop: Promise<void> | null = null;

  function note(message: string): void {
    options.log.write(`[obrador] ${options.name}: ${message}\n`);
  }

  async function launchOnce(signal: AbortSignal): Promise<string> {
    const phases = await options.phases();

    for (const [index, spec] of phases.entries()) {
      if (signal.aborted) return "stopped";
      const isLast = index === phases.length - 1;
      const output = (chunk: string) => options.log.write(chunk);

      const handle = await options.runner.start({ ...spec, onOutput: output });
      current = handle;
      // stop() may have run while the process was starting, when there was nothing to signal.
      if (signal.aborted) await handle.stop("TERM");
      status = { ...status, state: isLast ? "running" : "starting", pid: handle.pid };
      const exit = await handle.exited;
      current = null;

      const outcome = exit.signal ?? `code ${exit.code}`;
      const description = `'${spec.command} ${spec.args.join(" ")}' exited with ${outcome}`;
      if (isLast || exit.code !== 0) return description;
      await spec.onSuccess?.();
    }
    return "nothing to run";
  }

  async function run(signal: AbortSignal): Promise<void> {
    let attempt = 0;

    while (!signal.aborted) {
      const startedAt = clock.now();
      status = { ...status, state: "starting", pid: null };

      let lastExit: string;
      try {
        lastExit = await launchOnce(signal);
      } catch (error) {
        lastExit = error instanceof Error ? error.message : String(error);
      }
      if (signal.aborted) break;

      const ranFor = clock.now() - startedAt;
      attempt = ranFor >= STABLE_AFTER_MS ? 0 : attempt + 1;
      const delay = backoffDelay(attempt - 1);
      status = { state: "waiting", pid: null, restarts: status.restarts + 1, lastExit };
      note(`${lastExit}; restarting in ${delay} ms`);
      await clock.sleep(delay, signal);
    }
  }

  return {
    start() {
      if (loop !== null) return;
      abort = new AbortController();
      status = { ...status, state: "starting" };
      loop = run(abort.signal);
    },
    async stop() {
      if (loop === null) return;
      abort?.abort();
      await current?.stop("TERM");
      const escalation = setTimeout(() => void current?.stop("KILL"), STOP_GRACE_MS);
      await loop;
      clearTimeout(escalation);
      loop = null;
      current = null;
      status = { ...status, state: "stopped", pid: null };
    },
    status: () => status,
  };
}
