import assert from "node:assert/strict";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "bun:test";
import {
  createDeployLock,
  createFileStateStore,
  EMPTY_STATE,
  effectiveDeployMode,
  lockedMessage,
  replaceUnreadableState,
  type ReleaseRecord,
  rollbackTarget,
  type State,
  selectPrune,
  withActivated,
  withDeployMode,
  withFailed,
  withInterruptedDeploy,
} from "@/state.ts";
import { SHA_A, SHA_B, tempDir } from "./helpers.ts";

function release(id: string, status: ReleaseRecord["status"], day: number): ReleaseRecord {
  const createdAt = `2026-01-${String(day).padStart(2, "0")}T00:00:00.000Z`;
  return { id, status, createdAt, port: status === "active" ? 5000 : null, migrations: [] };
}

test("prune keeps the newest releases up to the limit, counting the active one", () => {
  const releases = [
    release("r1", "healthy", 1),
    release("r2", "healthy", 2),
    release("r3", "healthy", 3),
    release("r4", "active", 4),
  ];

  assert.deepEqual(selectPrune(releases, 3), ["r1"]);
  assert.deepEqual(selectPrune(releases, 4), []);
});

test("prune never selects the active release, even when it is the oldest", () => {
  const releases = [
    release("old-active", "active", 1),
    release("r2", "healthy", 2),
    release("r3", "healthy", 3),
  ];

  assert.deepEqual(selectPrune(releases, 1), ["r3", "r2"]);
  assert.deepEqual(selectPrune(releases, 2), ["r2"]);
});

test("failed deploys do not push out releases that a rollback needs", () => {
  const releases = [
    release("good", "healthy", 1),
    release("live", "active", 2),
    release("f1", "failed", 3),
    release("f2", "failed", 4),
    release("f3", "failed", 5),
  ];

  assert.deepEqual(selectPrune(releases, 2), ["f1"]);
});

test("rollback without a target picks the newest healthy release older than the active one", () => {
  const state: State = {
    ...EMPTY_STATE,
    releases: [
      release("r1", "healthy", 1),
      release("r2", "healthy", 2),
      release("r3", "active", 3),
      release("r4", "healthy", 4),
      release("bad", "failed", 2),
    ],
  };

  assert.deepEqual(rollbackTarget(state, undefined), { ok: true, id: "r2" });
  assert.deepEqual(rollbackTarget(state, "r4"), { ok: true, id: "r4" });
});

test("a release that a rollback left behind is not chosen again, and prune removes it first", () => {
  const deployed = (state: State, id: string, day: number) =>
    withActivated(state, { id, port: 5000, at: `2026-01-0${day}T00:00:00.000Z`, migrations: [] });
  const wentBack = (state: State, id: string) =>
    withActivated(state, { id, port: 5000, at: "2026-02-01T00:00:00.000Z" });

  const goodThenBad = deployed(deployed(EMPTY_STATE, "good", 1), "bad", 2);
  const next = deployed(wentBack(goodThenBad, "good"), "next", 3);

  assert.deepEqual(rollbackTarget(next, undefined), { ok: true, id: "good" });
  assert.deepEqual(selectPrune(next.releases, 2), ["bad"]);

  // Each rollback goes one release further back, and one can still be chosen by its id.
  const oldest = wentBack(next, "good");
  assert.equal(rollbackTarget(oldest, undefined).ok, false);
  assert.deepEqual(rollbackTarget(oldest, "bad"), { ok: true, id: "bad" });

  // Serving it again makes it a normal release.
  const later = deployed(wentBack(oldest, "bad"), "later", 4);
  assert.deepEqual(rollbackTarget(later, undefined), { ok: true, id: "bad" });
});

test("rollback refuses failed, active and unknown releases, and an empty history", () => {
  const state: State = {
    ...EMPTY_STATE,
    releases: [release("live", "active", 2), release("bad", "failed", 1)],
  };

  assert.equal(rollbackTarget(state, "bad").ok, false);
  assert.equal(rollbackTarget(state, "live").ok, false);
  assert.equal(rollbackTarget(state, "missing").ok, false);
  assert.equal(rollbackTarget(state, undefined).ok, false);
});

test("activating a release demotes the previous one and frees its port", () => {
  const before: State = { ...EMPTY_STATE, releases: [release("old", "active", 1)] };

  const after = withActivated(before, {
    id: "new",
    port: 5001,
    at: "2026-02-01T00:00:00.000Z",
    migrations: ["0001"],
  });

  assert.deepEqual(
    after.releases.map((entry) => [entry.id, entry.status, entry.port]),
    [
      ["old", "healthy", null],
      ["new", "active", 5001],
    ],
  );
});

test("a rollback keeps the deploy date and migrations of the release it activates", () => {
  const old = { ...release("old", "healthy", 1), migrations: ["0000"] };
  const before: State = { ...EMPTY_STATE, releases: [old, release("new", "active", 2)] };

  const after = withActivated(before, { id: "old", port: 5002, at: "2026-03-01T00:00:00.000Z" });

  const activated = after.releases.find((entry) => entry.id === "old");
  assert.equal(activated?.createdAt, old.createdAt);
  assert.deepEqual(activated?.migrations, ["0000"]);
  assert.equal(activated?.status, "active");
});

test("a failed deploy is recorded with its step and leaves the active release alone", () => {
  const before: State = { ...EMPTY_STATE, releases: [release("live", "active", 1)] };

  const after = withFailed(before, {
    id: SHA_A,
    step: "check",
    error: "tests failed",
    at: "2026-02-01T00:00:00.000Z",
    migrations: [],
  });

  assert.equal(after.releases.find((entry) => entry.id === "live")?.status, "active");
  const failed = after.releases.find((entry) => entry.id === SHA_A);
  assert.equal(failed?.status, "failed");
  assert.equal(failed?.failedStep, "check");
});

test("a deploy that was running when the deployer stopped is recorded as failed", () => {
  const before: State = {
    ...EMPTY_STATE,
    lastDeploy: { release: SHA_A, status: "running", startedAt: "2026-01-01T00:00:00.000Z" },
  };

  const after = withInterruptedDeploy(before, "2026-01-01T00:05:00.000Z");

  assert.equal(after.lastDeploy?.status, "failed");
});

test("the lock admits one holder and names it to the second caller", () => {
  const lock = createDeployLock();
  const holder = { operation: "deploy" as const, by: "agent", since: "2026-01-01T00:00:00.000Z" };

  const release1 = lock.tryAcquire(holder);
  const release2 = lock.tryAcquire({ ...holder, by: "someone-else" });

  assert.notEqual(release1, null);
  assert.equal(release2, null);
  assert.match(lockedMessage(lock.holder() ?? holder), /deploy started by agent/);

  release1?.();
  assert.equal(lock.holder(), null);
  assert.notEqual(lock.tryAcquire(holder), null);
});

test("the lock file exists only while the lock is held", () => {
  const file = join(tempDir(), "state", "deploy.lock");
  const lock = createDeployLock(file);

  const release1 = lock.tryAcquire({ operation: "deploy", by: "agent", since: "now" });
  assert.equal(existsSync(file), true);

  release1?.();
  assert.equal(existsSync(file), false);
});

test("the state file survives a round trip and concurrent updates do not lose changes", async () => {
  const file = join(tempDir(), "releases.json");
  const store = createFileStateStore(file);

  const add = (id: string) =>
    store.update((state) => withActivated(state, { id, port: 5000, at: id, migrations: [] }));
  await Promise.all([add(SHA_A), add(SHA_B)]);

  const reread = await createFileStateStore(file).read();
  assert.deepEqual(reread.releases.map((entry) => entry.id).sort(), [SHA_A, SHA_B]);
  assert.equal(reread.releases.filter((entry) => entry.status === "active").length, 1);
});

test("the stored deploy mode wins over the variable and survives a restart", async () => {
  const file = join(tempDir(), "releases.json");
  const beforeRestart = createFileStateStore(file);
  assert.equal(effectiveDeployMode(await beforeRestart.read(), "auto"), "auto");
  assert.equal(effectiveDeployMode(await beforeRestart.read(), "approve"), "approve");

  await beforeRestart.update((state) => withDeployMode(state, "approve"));

  const afterRestart = await createFileStateStore(file).read();
  assert.equal(afterRestart.deployMode, "approve");
  assert.equal(effectiveDeployMode(afterRestart, "auto"), "approve");
});

test("a state file written before the mode was stored reads as no stored mode", async () => {
  const file = join(tempDir(), "releases.json");
  writeFileSync(file, JSON.stringify({ releases: [], pending: [], lastDeploy: null }));

  const state = await createFileStateStore(file).read();

  assert.equal(state.deployMode, null);
  assert.equal(effectiveDeployMode(state, "approve"), "approve");
});

test("a state file that cannot be read is kept aside, and the new state asks for approval", async () => {
  const now = new Date("2026-06-01T12:00:00.000Z");
  const unknownStatus = { releases: [{ ...release(SHA_A, "active", 1), status: "paused" }] };
  for (const content of ["", '{"releases": [', JSON.stringify(unknownStatus)]) {
    const directory = tempDir();
    const file = join(directory, "releases.json");
    writeFileSync(file, content);

    const copy = await replaceUnreadableState(file, now);

    assert.ok(copy);
    assert.equal(readFileSync(copy, "utf8"), content);
    const state = await createFileStateStore(file).read();
    assert.deepEqual(state, { ...EMPTY_STATE, deployMode: "approve" });
  }
});

test("a state file that can be read, or that does not exist, is left as it is", async () => {
  const directory = tempDir();
  const file = join(directory, "releases.json");
  assert.equal(await replaceUnreadableState(file, new Date()), null);
  assert.deepEqual(readdirSync(directory), []);

  await createFileStateStore(file).update((state) => withDeployMode(state, "auto"));
  assert.equal(await replaceUnreadableState(file, new Date()), null);
  assert.equal((await createFileStateStore(file).read()).deployMode, "auto");
  assert.deepEqual(readdirSync(directory), ["releases.json"]);
});

test("changing the mode keeps pending requests", () => {
  const pending = [
    { release: SHA_A, requestedAt: "2026-01-01T00:00:00.000Z", requestedBy: "agent" },
  ];
  const before: State = { ...EMPTY_STATE, pending, deployMode: "approve" };

  const after = withDeployMode(before, "auto");

  assert.equal(after.deployMode, "auto");
  assert.deepEqual(after.pending, pending);
});

test("a lock whose file cannot be written is still held and released", () => {
  const readOnly = join(tempDir(), "state");
  mkdirSync(readOnly, { mode: 0o500 });
  const lock = createDeployLock(join(readOnly, "deploy.lock"));

  const release = lock.tryAcquire({ operation: "deploy", by: "agent", since: "now" });
  assert.ok(release !== null);
  assert.equal(lock.holder()?.by, "agent");

  release();
  assert.equal(lock.holder(), null);
});
