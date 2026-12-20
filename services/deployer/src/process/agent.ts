import { existsSync } from "node:fs";
import { rm } from "node:fs/promises";
import { writeFileAtomic } from "@/files.ts";
import { type Clock, systemClock } from "./supervisor.ts";

const STOP_GRACE_MS = 10_000;
const POLL_MS = 250;

export type AgentState = "running" | "stopped";

export interface Agent {
  state(): AgentState;
  // Ends every process of user `agent` and keeps T3 Code from starting until `start`.
  stop(): Promise<void>;
  start(): Promise<void>;
}

export type AgentOptions = {
  // The image's T3 Code service waits while this file exists, so the file is the stored state:
  // it survives a restart of the deployer and of the container.
  stopFile: string;
  signalAll(signal: "TERM" | "KILL"): Promise<void>;
  // True while a process of user `agent` is alive.
  anyAlive(): Promise<boolean>;
  clock?: Clock;
};

export function createAgent(options: AgentOptions): Agent {
  const clock = options.clock ?? systemClock;
  let queue: Promise<void> = Promise.resolve();

  // A start requested during a stop waits for it, so the stop cannot kill what the start began.
  function inOrder(task: () => Promise<void>): Promise<void> {
    const result = queue.then(task);
    queue = result.catch(() => undefined);
    return result;
  }

  async function stop(): Promise<void> {
    await writeFileAtomic(options.stopFile, "", { mode: 0o644 });
    await options.signalAll("TERM");

    const deadline = clock.now() + STOP_GRACE_MS;
    while (clock.now() < deadline && (await options.anyAlive())) {
      await clock.sleep(POLL_MS);
    }

    if (await options.anyAlive()) await options.signalAll("KILL");
  }

  return {
    state: () => (existsSync(options.stopFile) ? "stopped" : "running"),
    stop: () => inOrder(stop),
    start: () => inOrder(() => rm(options.stopFile, { force: true })),
  };
}
