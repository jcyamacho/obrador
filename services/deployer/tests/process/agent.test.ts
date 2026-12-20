import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { test } from "bun:test";
import { createAgent } from "@/process/agent.ts";
import { tempDir } from "../helpers.ts";

// `alive` answers each check for remaining processes, in order; its last answer repeats.
function setup(alive: boolean[]) {
  const stopFile = join(tempDir(), "agent-stopped");
  const signals: string[] = [];
  const answers = [...alive];
  let time = 0;

  const agent = createAgent({
    stopFile,
    signalAll: async (signal) => {
      signals.push(signal);
    },
    anyAlive: async () => (answers.length > 1 ? (answers.shift() as boolean) : answers[0] === true),
    clock: {
      now: () => time,
      sleep: async (ms) => {
        time += ms;
      },
    },
  });
  return { agent, stopFile, signals, elapsed: () => time };
}

test("a stopped agent is marked on disk until it is started", async () => {
  const { agent, stopFile } = setup([false]);
  assert.equal(agent.state(), "running");

  await agent.stop();
  assert.equal(agent.state(), "stopped");
  assert.equal(existsSync(stopFile), true);

  await agent.start();
  assert.equal(agent.state(), "running");
  assert.equal(existsSync(stopFile), false);
});

test("processes that end in time are not killed", async () => {
  const { agent, signals } = setup([true, true, false]);

  await agent.stop();

  assert.deepEqual(signals, ["TERM"]);
});

test("processes that outlive the grace period are killed", async () => {
  const { agent, signals, elapsed } = setup([true]);

  await agent.stop();

  assert.deepEqual(signals, ["TERM", "KILL"]);
  assert.equal(elapsed() >= 10_000, true);
});

test("a start requested during a stop takes effect after it", async () => {
  const { agent, signals } = setup([false]);

  const stopping = agent.stop();
  const starting = agent.start();
  await Promise.all([stopping, starting]);

  assert.deepEqual(signals, ["TERM"]);
  assert.equal(agent.state(), "running");
});
