import assert from "node:assert/strict";
import {
  existsSync,
  mkdirSync,
  readlinkSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { test } from "bun:test";
import { boot } from "@/boot.ts";
import { createProdDatabase } from "@/db/prod.ts";
import { withDatabase } from "@/db/sqlite.ts";
import type { Preview } from "@/process/preview.ts";
import { restoreProduction } from "@/pipeline/restore.ts";
import { createProcessRunner } from "@/process/runner.ts";
import { activeRelease, EMPTY_STATE } from "@/state.ts";
import { createHarness, fakeChildEnv, type Harness } from "./helpers.ts";

// A new installation: no release, no database. The seed release is a real directory and the
// production database is a real SQLite file; only the release process is a fake.

type Installation = { harness: Harness; previewStarts: number[]; boot(): Promise<void> };

function newInstallation(): Installation {
  const harness = createHarness({ initial: EMPTY_STATE });
  const { paths } = harness;
  rmSync(paths.current);
  rmSync(join(paths.releases, "seed"), { recursive: true });
  void harness.releases.stop("seed");

  mkdirSync(join(paths.seedRelease, ".output", "server"), { recursive: true });
  mkdirSync(join(paths.seedRelease, "drizzle", "meta"), { recursive: true });
  writeFileSync(join(paths.seedRelease, ".output", "server", "index.mjs"), "// seed server\n");
  writeFileSync(join(paths.seedRelease, "release.json"), "{}");
  symlinkSync("../server/index.mjs", join(paths.seedRelease, ".output", "relative-link"));
  symlinkSync("/etc/hosts", join(paths.seedRelease, ".output", "absolute-link"));
  writeFileSync(
    join(paths.seedRelease, "drizzle", "0000_init.sql"),
    "CREATE TABLE notes (id integer PRIMARY KEY, body text NOT NULL);",
  );
  const journal = { entries: [{ idx: 0, when: 1000, tag: "0000_init", breakpoints: true }] };
  writeFileSync(
    join(paths.seedRelease, "drizzle", "meta", "_journal.json"),
    JSON.stringify(journal),
  );

  mkdirSync(paths.prodDbDir, { recursive: true });
  mkdirSync(paths.state, { recursive: true });
  const runner = createProcessRunner({ userSwitch: "none", path: process.env.PATH ?? "" });
  harness.deps.database = createProdDatabase({
    database: paths.prodDb,
    backupsDir: paths.backups,
    runner,
    childEnv: fakeChildEnv,
  });

  const previewStarts: number[] = [];
  const preview: Preview = {
    enabled: true,
    start: () => {
      previewStarts.push(1);
    },
    stop: async () => undefined,
    restart: async () => undefined,
    status: () => ({ enabled: true, state: "running", pid: 1, restarts: 0, lastExit: null }),
  };

  return {
    harness,
    previewStarts,
    boot: () =>
      boot({
        pipeline: harness.deps,
        seedRelease: paths.seedRelease,
        lockFile: paths.lockFile,
        preview,
      }),
  };
}

function tables(database: string): unknown[] {
  return withDatabase(database, (connection) =>
    connection
      .query("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name")
      .values()
      .map((row) => row[0]),
  );
}

test("the first boot installs the seed release, creates and migrates the database, and serves it", async () => {
  const installation = newInstallation();
  const { harness } = installation;
  const { paths } = harness;

  await installation.boot();

  const state = await harness.state.read();
  const active = activeRelease(state);
  assert.equal(active?.id, "seed");
  assert.deepEqual(active?.migrations, ["0000_init"]);
  assert.deepEqual(harness.releases.started, [{ id: "seed", port: 5000 }]);
  assert.deepEqual(harness.proxyPorts, [5000]);
  assert.equal(readlinkSync(paths.current), join("releases", "seed"));
  assert.equal(existsSync(join(paths.releases, "seed", ".output", "server", "index.mjs")), true);
  // Links in the seed release are copied as they are written, not resolved.
  const output = join(paths.releases, "seed", ".output");
  assert.equal(readlinkSync(join(output, "relative-link")), "../server/index.mjs");
  assert.equal(readlinkSync(join(output, "absolute-link")), "/etc/hosts");

  assert.deepEqual(tables(paths.prodDb), ["__drizzle_migrations", "notes"]);
  assert.equal(statSync(paths.prodDb).mode & 0o777, 0o660);
  assert.equal(existsSync(join(paths.backups, "pre-seed.db.gz")), true);
  assert.deepEqual(installation.previewStarts, [1]);
});

test("only the boot that installs the seed release stores its commit", async () => {
  const installation = newInstallation();
  const { harness } = installation;
  let stored = 0;
  harness.deps.mirror = {
    ...harness.deps.mirror,
    importSeed: async () => {
      stored += 1;
      throw new Error("Bundling branch main failed");
    },
  };

  await installation.boot();
  assert.equal(activeRelease(await harness.state.read())?.id, "seed");
  await installation.boot();

  assert.equal(stored, 1);
});

test("a boot leaves a preview stopped that an admin stopped in the panel", async () => {
  const installation = newInstallation();
  writeFileSync(installation.harness.paths.previewStopFile, "");

  await installation.boot();

  assert.deepEqual(installation.previewStarts, []);
});

test("a later boot starts the current release again without migrating or backing up", async () => {
  const installation = newInstallation();
  const { harness } = installation;
  await installation.boot();
  rmSync(join(harness.paths.backups, "pre-seed.db.gz"));
  await harness.releases.stop("seed");
  writeFileSync(harness.paths.lockFile, "left by a crash");

  await installation.boot();

  const state = await harness.state.read();
  assert.equal(activeRelease(state)?.id, "seed");
  assert.deepEqual(activeRelease(state)?.migrations, ["0000_init"]);
  assert.equal(harness.releases.started.length, 2);
  assert.equal(existsSync(join(harness.paths.backups, "pre-seed.db.gz")), false);
  assert.equal(existsSync(harness.paths.lockFile), false);
});

test("when the seed release does not become healthy, nothing is served and the panel can still start", async () => {
  const installation = newInstallation();
  const { harness } = installation;
  harness.deps.probe = async () => false;

  await installation.boot();

  const state = await harness.state.read();
  assert.equal(activeRelease(state), undefined);
  assert.deepEqual(harness.proxyPorts, []);
  assert.equal(existsSync(harness.paths.current), false);
  assert.equal(harness.releases.ports().has("seed"), false);
  assert.deepEqual(installation.previewStarts, [1]);
});

test("after a boot with a damaged database, a restore starts the release and sends it the traffic", async () => {
  const installation = newInstallation();
  const { harness } = installation;
  const { paths } = harness;
  await installation.boot();
  await harness.releases.stop("seed");
  writeFileSync(paths.prodDb, "not a database ".repeat(1000));
  await installation.boot();
  assert.equal(harness.releases.started.length, 1);
  assert.equal(harness.proxyPorts.length, 1);

  const replaced = await restoreProduction(harness.deps, join(paths.backups, "pre-seed.db.gz"));

  assert.equal(replaced?.kind, "file");
  assert.equal(harness.releases.started.length, 2);
  assert.deepEqual(harness.releases.started.at(-1), { id: "seed", port: 5000 });
  assert.deepEqual(harness.proxyPorts, [5000, 5000]);
});

test("on a full disk the current release still starts and gets its traffic", async () => {
  const installation = newInstallation();
  const { harness } = installation;
  await installation.boot();
  await harness.releases.stop("seed");
  harness.deps.state = {
    read: () => harness.state.read(),
    update: async () => {
      throw new Error("ENOSPC: no space left on device");
    },
  };

  await installation.boot();

  assert.deepEqual(harness.releases.started.at(-1), { id: "seed", port: 5000 });
  assert.equal(harness.proxyPorts.at(-1), 5000);
  assert.equal(installation.previewStarts.length, 2);
});
