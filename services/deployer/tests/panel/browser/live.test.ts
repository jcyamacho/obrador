import assert from "node:assert/strict";
import { test } from "bun:test";
import { type LiveState, nextState } from "@/panel/browser/live.ts";
import type { OverviewData } from "@/panel/pages/overview.tsx";
import type { LiveAnswer } from "@/panel/state.ts";
import { emptyStatus } from "../../helpers.ts";

const memory = (agent: number) => ({ website: 1, agent, preview: 1, services: 1 });

const overview = (data: Partial<OverviewData> = {}): OverviewData => ({
  status: emptyStatus(),
  onboarding: { visible: false, steps: [] },
  modelCredentialConfigured: false,
  media: null,
  backupFailures: [],
  memory: memory(1),
  places: [],
  pairing: null,
  ...data,
});

const state = (data: Partial<LiveState> = {}): LiveState => ({
  build: "one",
  waiting: 0,
  arrivals: 0,
  ...data,
});

const answer = (data: Partial<LiveAnswer> = {}): LiveAnswer => ({
  build: "one",
  waiting: 0,
  ...data,
});

test("only a growing number of approvals counts as an arrival", () => {
  const one = nextState(state(), answer({ waiting: 1 }), false);
  const same = nextState(one, answer({ waiting: 1 }), false);
  const none = nextState(same, answer({ waiting: 0 }), false);
  const again = nextState(none, answer({ waiting: 1 }), false);

  assert.deepEqual(
    [one, same, none, again].map(({ waiting, arrivals }) => [waiting, arrivals]),
    [
      [1, 1],
      [1, 1],
      [0, 1],
      [1, 2],
    ],
  );
});

test("while the controls are in use, only the memory and the number of approvals change", () => {
  const stopped = { ...emptyStatus(), agent: "stopped" as const };
  const before = state({ overview: overview() });
  const newer = answer({ waiting: 1, overview: overview({ status: stopped, memory: memory(9) }) });

  const inUse = nextState(before, newer, true);
  const free = nextState(inUse, newer, false);

  assert.equal(inUse.waiting, 1);
  assert.equal(inUse.overview?.status.agent, "running");
  assert.deepEqual(inUse.overview?.memory, memory(9));
  assert.equal(free.overview?.status.agent, "stopped");
});

test("a pairing link stays although no later answer holds it", () => {
  const pairing = { kind: "link" as const, url: "https://agent.example.com/pair#token=abc" };
  const before = state({ overview: overview({ pairing }) });

  const after = nextState(before, answer({ overview: overview() }), false);

  assert.deepEqual(after.overview?.pairing, pairing);
});

test("a log changes also while the controls are in use", () => {
  const log = (lines: string[]) => ({
    kind: "deploy" as const,
    release: "seed",
    lines,
    message: null,
  });
  const before = state({ logs: log(["one"]) });

  const after = nextState(before, answer({ logs: log(["one", "two"]) }), true);

  assert.deepEqual(after.logs?.lines, ["one", "two"]);
});

test("an answer without the content of the page keeps the one that it shows", () => {
  const logs = { kind: "preview" as const, release: null, lines: ["one"], message: null };
  const before = state({ overview: overview(), logs });

  const after = nextState(before, answer(), false);

  assert.deepEqual(after.overview, before.overview);
  assert.deepEqual(after.logs, logs);
});
