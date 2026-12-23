import { join } from "node:path";
import { createLineSplitter, type LogSink, redact } from "@/logs.ts";
import type { ChildEnv } from "./child-env.ts";
import type { ProcessRunner } from "./runner.ts";
import { type Clock, createSupervisor, type Supervisor } from "./supervisor.ts";

export interface ReleaseProcesses {
  start(id: string, port: number): Promise<void>;
  stop(id: string): Promise<void>;
  stopAfter(id: string, delayMs: number): void;
  restart(id: string): Promise<void>;
  ports(): Map<string, number>;
  // Exits since the release was started. A deploy uses it to fail before the health timeout.
  restarts(id: string): number;
  // Resolves when no release has a process left, also those that were already ending.
  stopAll(): Promise<void>;
}

export type ReleaseProcessOptions = {
  runner: ProcessRunner;
  releasesDir: string;
  childEnv: ChildEnv;
  logFor(id: string): LogSink;
  clock?: Clock;
};

type Running = { port: number; supervisor: Supervisor; stopTimer: NodeJS.Timeout | null };

export function createReleaseProcesses(options: ReleaseProcessOptions): ReleaseProcesses {
  const running = new Map<string, Running>();
  // Releases that are ending. They leave `running` at once, but still have the database open.
  const ending = new Map<string, Promise<void>>();

  function supervise(id: string, port: number): Supervisor {
    const log = options.logFor(id);
    let secrets: string[] = [];
    const lines = createLineSplitter((line) => log.write(`${redact(line, secrets)}\n`));

    return createSupervisor({
      name: `release ${id}`,
      runner: options.runner,
      log: { write: (text) => lines.push(text) },
      ...(options.clock === undefined ? {} : { clock: options.clock }),
      async phases() {
        // Read on every launch, so a restart picks up changed variables.
        secrets = await options.childEnv.prodValues();
        const env = await options.childEnv.release(port);
        return [
          {
            user: "app",
            command: "bun",
            args: [".output/server/index.mjs"],
            cwd: join(options.releasesDir, id),
            env,
          },
        ];
      },
    });
  }

  async function stop(id: string): Promise<void> {
    const entry = running.get(id);
    if (entry === undefined) return ending.get(id);
    if (entry.stopTimer !== null) clearTimeout(entry.stopTimer);
    running.delete(id);

    const end = entry.supervisor.stop().finally(() => ending.delete(id));
    ending.set(id, end);
    await end;
  }

  async function start(id: string, port: number): Promise<void> {
    await stop(id);
    const supervisor = supervise(id, port);
    running.set(id, { port, supervisor, stopTimer: null });
    supervisor.start();
  }

  return {
    start,
    stop,
    stopAfter(id, delayMs) {
      const entry = running.get(id);
      if (entry === undefined) return;
      entry.stopTimer = setTimeout(() => void stop(id), delayMs);
    },
    async restart(id) {
      const entry = running.get(id);
      if (entry === undefined) return;
      await start(id, entry.port);
    },
    ports: () => new Map([...running].map(([id, entry]) => [id, entry.port])),
    restarts: (id) => running.get(id)?.supervisor.status().restarts ?? 0,
    async stopAll() {
      const ids = [...running.keys()];
      await Promise.all([...ids.map(stop), ...ending.values()]);
    },
  };
}

export const PORT_RANGE = { first: 5000, last: 5099 } as const;

// Candidate ports in order: every port of the range that no tracked release holds.
export function freePorts(used: ReadonlySet<number>): number[] {
  const size = PORT_RANGE.last - PORT_RANGE.first + 1;
  const all = Array.from({ length: size }, (_, offset) => PORT_RANGE.first + offset);
  return all.filter((port) => !used.has(port));
}

export function pickPort(used: ReadonlySet<number>): number | null {
  return freePorts(used)[0] ?? null;
}
