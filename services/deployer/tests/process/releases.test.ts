import assert from "node:assert/strict";
import { test } from "bun:test";
import { createReleaseProcesses } from "@/process/releases.ts";
import type { ExitInfo, ProcessRunner } from "@/process/runner.ts";
import { fakeChildEnv, fakeRunner, SHA_A } from "../helpers.ts";

test("stopping every release waits for one that was already ending", async () => {
  const exit = Promise.withResolvers<ExitInfo>();
  const started = Promise.withResolvers<void>();
  const runner: ProcessRunner = {
    ...fakeRunner(),
    start: async () => {
      started.resolve();
      return { pid: 10, exited: exit.promise, stop: async () => undefined };
    },
  };
  const releases = createReleaseProcesses({
    runner,
    releasesDir: "/releases",
    childEnv: fakeChildEnv,
    logFor: () => ({ write: () => undefined }),
  });
  await releases.start(SHA_A, 5000);
  await started.promise;
  const events: string[] = [];

  const ending = releases.stop(SHA_A);
  const allStopped = releases.stopAll().then(() => events.push("all stopped"));
  await Bun.sleep(5);
  events.push("process exits");
  exit.resolve({ code: 0, signal: null });
  await Promise.all([ending, allStopped]);

  assert.deepEqual(events, ["process exits", "all stopped"]);
});
