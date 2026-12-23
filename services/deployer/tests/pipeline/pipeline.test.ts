import assert from "node:assert/strict";
import { existsSync, readFileSync, readlinkSync, statSync, symlinkSync } from "node:fs";
import { join } from "node:path";
import { test } from "bun:test";
import { runDeploy } from "@/pipeline/deploy.ts";
import { runRollback } from "@/pipeline/rollback.ts";
import type { CommandSpec } from "@/process/runner.ts";
import { activeRelease, findRelease, type State, type StepName } from "@/state.ts";
import {
  createHarness,
  type HarnessOptions,
  isBun,
  releaseExists,
  SHA_A,
  SHA_B,
} from "../helpers.ts";

const bun =
  (...words: string[]) =>
  (spec: CommandSpec) =>
    isBun(spec, ...words);

test("a successful deploy switches traffic to the new release and keeps the old one for rollback", async () => {
  const harness = createHarness();

  const outcome = await runDeploy(harness.deps, { caller: "agent" }, harness.emit);

  assert.deepEqual(outcome, { ok: true, release: SHA_A });
  const state = await harness.state.read();
  const active = activeRelease(state);
  assert.equal(active?.id, SHA_A);
  assert.equal(active?.port, 5001);
  assert.deepEqual(active?.migrations, ["0000_init"]);
  assert.equal(findRelease(state, "seed")?.status, "healthy");
  assert.equal(state.lastDeploy?.status, "succeeded");

  assert.deepEqual(harness.proxyPorts, [5001]);
  assert.equal(readlinkSync(harness.paths.current), join("releases", SHA_A));
  assert.deepEqual(harness.releases.delayedStops, [{ id: "seed", delayMs: 10_000 }]);
  assert.equal(harness.backups.length, 1);
  assert.ok(harness.backups[0]?.endsWith(`pre-${SHA_A}.db.gz`));
  assert.equal(existsSync(join(harness.paths.builds, SHA_A)), false);
  assert.equal(harness.events.at(-1)?.type, "done");
});

test("the production database file is made ready before a release is started", async () => {
  const harness = createHarness({ pending: [] });
  const order: string[] = [];
  const { ensure } = harness.deps.database;
  const { start } = harness.releases;
  harness.deps.database.ensure = async () => {
    order.push("ensure");
    await ensure();
  };
  harness.releases.start = async (id, port) => {
    order.push("start");
    await start(id, port);
  };

  await runDeploy(harness.deps, { caller: "agent" }, harness.emit);
  await harness.releases.stop("seed");
  await runRollback(harness.deps, { release: "seed", caller: "agent" });

  assert.deepEqual(
    order.filter((step, index) => step !== order[index - 1]),
    ["ensure", "start", "ensure", "start"],
  );
});

test("the release holds the build output with modes the app user can read", async () => {
  const harness = createHarness();

  await runDeploy(harness.deps, { caller: "agent" }, harness.emit);

  const release = join(harness.paths.releases, SHA_A);
  const server = join(release, ".output", "server", "index.mjs");
  assert.equal(readFileSync(server, "utf8"), "// server\n");
  assert.equal(statSync(server).mode & 0o777, 0o644);
  assert.equal(statSync(release).mode & 0o777, 0o755);
  const manifest = JSON.parse(readFileSync(join(release, "release.json"), "utf8"));
  assert.equal(manifest.id, SHA_A);
});

test("agent-written code runs as agent or app, never as obrador", async () => {
  const harness = createHarness();

  await runDeploy(harness.deps, { caller: "agent" }, harness.emit);

  const commands = harness.runner.calls.filter((spec) => spec.command === "bun");
  assert.deepEqual(
    commands.map((spec) => `${spec.user}: bun ${spec.args.join(" ")}`),
    [
      "agent: bun install --frozen-lockfile",
      "app: bun --no-env-file -e await import('./src/env.ts')",
      "agent: bun run check",
      "agent: bun run build",
    ],
  );
  const asObrador = harness.runner.calls.filter((spec) => spec.user === "obrador");
  assert.deepEqual(asObrador, []);
});

test("without pending migrations there is no backup and no migration", async () => {
  const harness = createHarness({ pending: [] });

  const outcome = await runDeploy(harness.deps, { caller: "agent" }, harness.emit);

  assert.equal(outcome.ok, true);
  assert.deepEqual(harness.backups, []);
  assert.deepEqual(harness.applied, []);
});

type FailureCase = {
  name: string;
  options: HarnessOptions;
  step: StepName;
  candidateStarted: boolean;
  migrations: string[];
};

const failures: FailureCase[] = [
  {
    name: "uncommitted changes",
    options: { dirtyTree: true },
    step: "snapshot",
    candidateStarted: false,
    migrations: [],
  },
  {
    name: "bun install",
    options: { failOn: bun("install") },
    step: "install",
    candidateStarted: false,
    migrations: [],
  },
  {
    name: "the production variable check",
    options: { failOn: bun("--no-env-file") },
    step: "env",
    candidateStarted: false,
    migrations: [],
  },
  {
    name: "bun run check",
    options: { failOn: bun("run", "check") },
    step: "check",
    candidateStarted: false,
    migrations: [],
  },
  {
    name: "bun run build",
    options: { failOn: bun("run", "build") },
    step: "build",
    candidateStarted: false,
    migrations: [],
  },
  {
    name: "a symlink under drizzle/",
    options: {
      afterBuild: (dir) => symlinkSync("/etc/passwd", join(dir, "drizzle", "0001_leak.sql")),
    },
    step: "package",
    candidateStarted: false,
    migrations: [],
  },
  {
    name: "the pre-migration backup",
    options: { backupFails: true },
    step: "backup",
    candidateStarted: false,
    migrations: [],
  },
  {
    name: "the migration",
    options: { migrationFails: true },
    step: "migrate",
    candidateStarted: false,
    migrations: [],
  },
  {
    name: "the health check",
    options: { healthy: false },
    step: "health",
    candidateStarted: true,
    migrations: ["0000_init"],
  },
  {
    name: "writing the proxy config",
    options: { proxyFailsOnPort: 5001 },
    step: "switch",
    candidateStarted: true,
    migrations: ["0000_init"],
  },
];

for (const failure of failures) {
  test(`when ${failure.name} fails, the previous release keeps serving`, async () => {
    const harness = createHarness(failure.options);

    const outcome = await runDeploy(harness.deps, { caller: "agent" }, harness.emit);

    assert.equal(outcome.ok, false);
    assert.equal(outcome.ok === false && outcome.step, failure.step);

    const state: State = await harness.state.read();
    assert.equal(activeRelease(state)?.id, "seed");
    assert.equal(activeRelease(state)?.port, 5000);
    const record = findRelease(state, SHA_A);
    assert.equal(record?.status, "failed");
    assert.equal(record?.failedStep, failure.step);
    assert.deepEqual(record?.migrations, failure.migrations);
    assert.equal(state.lastDeploy?.status, "failed");
    assert.equal(state.lastDeploy?.failedStep, failure.step);

    // Traffic never points at the candidate once the deploy has ended.
    assert.notEqual(harness.proxyPorts.at(-1), 5001);
    assert.equal(readlinkSync(harness.paths.current), join("releases", "seed"));
    assert.equal(releaseExists(harness.paths, SHA_A), false);
    assert.equal(existsSync(join(harness.paths.builds, SHA_A)), false);
    assert.deepEqual(harness.releases.delayedStops, []);
    assert.equal(harness.releases.ports().get("seed"), 5000);

    const candidateStopped = harness.releases.stopped.includes(SHA_A);
    assert.equal(candidateStopped, failure.candidateStarted);
    assert.equal(harness.releases.ports().has(SHA_A), false);

    const last = harness.events.at(-1);
    assert.equal(last?.type, "error");
    assert.ok(last?.type === "error" && last.hint.length > 0);
  });
}

test("a failed proxy write is rolled back to the previous release's port", async () => {
  const harness = createHarness({ proxyFailsOnPort: 5001 });

  await runDeploy(harness.deps, { caller: "agent" }, harness.emit);

  assert.deepEqual(harness.proxyPorts, [5000]);
});

test("a failed migration keeps the pre-migration backup", async () => {
  const harness = createHarness({ migrationFails: true });

  await runDeploy(harness.deps, { caller: "agent" }, harness.emit);

  assert.equal(existsSync(join(harness.paths.backups, `pre-${SHA_A}.db.gz`)), true);
});

test("a release that crashes while starting fails the deploy before the timeout", async () => {
  const harness = createHarness({ healthy: false });
  harness.releases.crashed.add(SHA_A);

  const outcome = await runDeploy(harness.deps, { caller: "agent" }, harness.emit);

  assert.equal(
    outcome.ok === false && outcome.message,
    "The release process exited while starting.",
  );
});

test("deploying the commit that is already active is refused", async () => {
  const harness = createHarness({ sha: SHA_A });
  await runDeploy(harness.deps, { caller: "agent" }, harness.emit);
  const commandsBefore = harness.runner.calls.length;

  const outcome = await runDeploy(harness.deps, { caller: "agent" }, harness.emit);

  assert.equal(outcome.ok, false);
  assert.match(outcome.ok === false ? outcome.message : "", /already active/);
  // Only the commit lookup ran; nothing was built.
  assert.equal(harness.runner.calls.length, commandsBefore + 1);
});

test("output of the production variable check is redacted in the deploy log", async () => {
  const harness = createHarness();
  const original = harness.runner.run;
  harness.deps.runner = {
    ...harness.runner,
    run: async (spec) => {
      if (isBun(spec, "--no-env-file")) spec.onOutput?.("STRIPE_KEY is prod-secret-value\n");
      return original(spec);
    },
  };

  await runDeploy(harness.deps, { caller: "agent" }, harness.emit);

  assert.doesNotMatch(harness.logText(), /prod-secret-value/);
  assert.match(harness.logText(), /STRIPE_KEY is \[redacted\]/);
});

test("rollback starts the previous release, switches traffic and applies no migration", async () => {
  const harness = createHarness();
  await runDeploy(harness.deps, { caller: "agent" }, harness.emit);
  await harness.releases.stop("seed");
  const appliedBefore = harness.applied.length;

  const outcome = await runRollback(harness.deps, { release: undefined, caller: "agent" });

  assert.deepEqual(outcome, { ok: true, release: "seed" });
  const state = await harness.state.read();
  assert.equal(activeRelease(state)?.id, "seed");
  assert.equal(findRelease(state, SHA_A)?.status, "healthy");
  assert.equal(harness.proxyPorts.at(-1), activeRelease(state)?.port);
  assert.equal(readlinkSync(harness.paths.current), join("releases", "seed"));
  assert.equal(harness.applied.length, appliedBefore);
  assert.deepEqual(harness.releases.delayedStops.at(-1), { id: SHA_A, delayMs: 10_000 });
});

test("a rollback whose release does not become healthy leaves the active release in place", async () => {
  const harness = createHarness();
  await runDeploy(harness.deps, { caller: "agent" }, harness.emit);
  await harness.releases.stop("seed");
  harness.deps.probe = async () => false;

  const outcome = await runRollback(harness.deps, { release: "seed", caller: "agent" });

  assert.equal(outcome.ok, false);
  const state = await harness.state.read();
  assert.equal(activeRelease(state)?.id, SHA_A);
  assert.equal(harness.proxyPorts.at(-1), 5001);
});

test("rollback to an unknown release is refused", async () => {
  const harness = createHarness();

  const outcome = await runRollback(harness.deps, { release: SHA_B, caller: "agent" });

  assert.equal(outcome.ok, false);
});

test("a deploy cancelled while it waits for the health check stops the new release", async () => {
  const harness = createHarness({ healthy: false });
  const controller = new AbortController();
  harness.deps.clock.sleep = async () => controller.abort(new Error("Cancelled by admin."));

  const outcome = await runDeploy(
    harness.deps,
    { caller: "agent", signal: controller.signal },
    harness.emit,
  );

  assert.deepEqual(outcome, {
    ok: false,
    release: SHA_A,
    step: "health",
    message: "Cancelled by admin.",
  });
  assert.equal(harness.releases.ports().has(SHA_A), false);
  assert.equal(activeRelease(await harness.state.read())?.id, "seed");
});

test("a deploy does not wait for the git remote; the deploy log gets the result", async () => {
  const harness = createHarness();
  harness.deps.pushEnabled = true;
  const answer = Promise.withResolvers<{ ok: boolean; output: string }>();
  harness.deps.mirror = { ...harness.deps.mirror, push: () => answer.promise };

  const outcome = await runDeploy(harness.deps, { caller: "agent" }, harness.emit);
  assert.equal(outcome.ok, true);
  assert.doesNotMatch(harness.logText(), /Pushed to the git remote/);

  answer.resolve({ ok: true, output: "" });
  await Bun.sleep(0);
  assert.match(harness.logText(), /Pushed to the git remote/);
});
