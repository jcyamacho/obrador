import assert from "node:assert/strict";
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  statSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { test } from "bun:test";
import { gunzipSync, gzipSync } from "node:zlib";
import {
  backupDatabase,
  expiredDailyBackups,
  isRestorable,
  listBackups,
  runDailyBackups,
} from "../src/db/backup.ts";
import {
  applyMigrations,
  JournalError,
  lastAppliedMillis,
  parseJournal,
  pendingMigrations,
  pendingTags,
} from "../src/db/migrations.ts";
import { readMediaUsage } from "../src/db/media.ts";
import { createProdDatabase } from "../src/db/prod.ts";
import { RestoreError, restoreDatabase } from "../src/db/restore.ts";
import { ensureSecrets } from "../src/db/secrets.ts";
import {
  ensureDatabaseFile,
  openDatabase,
  passesIntegrityCheck,
  withDatabase,
} from "../src/db/sqlite.ts";
import { createProcessRunner } from "../src/process/runner.ts";
import { fakeChildEnv, SHA_A, tempDir } from "./helpers.ts";

// These tests use real SQLite files in a temporary directory.

type Migration = { tag: string; when: number; sql: string };

const INIT: Migration = {
  tag: "0000_init",
  when: 1000,
  sql: "CREATE TABLE notes (id integer PRIMARY KEY, body text NOT NULL);\n--> statement-breakpoint\nINSERT INTO notes (body) VALUES ('from migration');",
};
const ADD_COLUMN: Migration = {
  tag: "0001_add_done",
  when: 2000,
  sql: "ALTER TABLE notes ADD COLUMN done integer NOT NULL DEFAULT 0;",
};

function drizzleDir(migrations: Migration[]): string {
  const directory = join(tempDir(), "drizzle");
  mkdirSync(join(directory, "meta"), { recursive: true });
  const entries = migrations.map((migration, idx) => ({
    idx,
    when: migration.when,
    tag: migration.tag,
    breakpoints: true,
  }));
  writeFileSync(join(directory, "meta", "_journal.json"), JSON.stringify({ entries }));
  for (const migration of migrations) {
    writeFileSync(join(directory, `${migration.tag}.sql`), migration.sql);
  }
  return directory;
}

function databasePath(name = "app.db"): string {
  const directory = join(tempDir(), "db");
  mkdirSync(directory, { recursive: true });
  return join(directory, name);
}

function values(database: string, sql: string): unknown[] {
  return withDatabase(database, (connection) =>
    connection
      .query(sql)
      .values()
      .map((row) => row[0]),
  );
}

async function databaseWithNotes(bodies: string[]): Promise<string> {
  const database = databasePath();
  await ensureDatabaseFile(database);
  await applyMigrations(database, drizzleDir([INIT]));
  withDatabase(database, (connection) => {
    connection.run("DELETE FROM notes");
    for (const body of bodies) connection.query("INSERT INTO notes (body) VALUES (?)").run(body);
  });
  return database;
}

test("every connection waits on locks, uses the write-ahead log and enforces foreign keys", () => {
  const connection = openDatabase(databasePath());
  const pragma = (name: string) => connection.query(`PRAGMA ${name}`).values()[0]?.[0];

  assert.equal(pragma("journal_mode"), "wal");
  assert.equal(pragma("busy_timeout"), 5000);
  assert.equal(pragma("foreign_keys"), 1);

  const inTransaction = connection.transaction(() => [
    pragma("busy_timeout"),
    pragma("foreign_keys"),
  ]);
  assert.deepEqual(inTransaction(), [5000, 1]);
  connection.close();
});

test("the production database is created group-writable, and so is its write-ahead log", async () => {
  const database = databasePath();

  await ensureDatabaseFile(database);

  assert.equal(statSync(database).mode & 0o777, 0o660);
  assert.equal(statSync(database).gid, statSync(join(database, "..")).gid);

  const connection = openDatabase(database);
  connection.run("CREATE TABLE t (id integer)");
  assert.equal(statSync(`${database}-wal`).mode & 0o777, 0o660);
  assert.equal(statSync(`${database}-shm`).mode & 0o777, 0o660);
  connection.close();
});

test("making the database file ready again keeps its data", async () => {
  const database = await databaseWithNotes(["kept"]);

  await ensureDatabaseFile(database);

  assert.deepEqual(values(database, "SELECT body FROM notes"), ["kept"]);
  assert.equal(statSync(database).mode & 0o777, 0o660);
});

test("on a new database every journal entry is pending, and none after migrating", async () => {
  const database = databasePath();
  const migrations = drizzleDir([INIT, ADD_COLUMN]);

  assert.equal(await lastAppliedMillis(database), null);
  assert.deepEqual(await pendingTags(database, migrations), ["0000_init", "0001_add_done"]);
  assert.equal(existsSync(database), false);

  await ensureDatabaseFile(database);
  assert.deepEqual(await pendingTags(database, migrations), ["0000_init", "0001_add_done"]);

  await applyMigrations(database, migrations);

  assert.deepEqual(await pendingTags(database, migrations), []);
  assert.equal(await lastAppliedMillis(database), 2000);
});

test("only migrations newer than the last applied one are pending and get applied", async () => {
  const database = databasePath();
  await ensureDatabaseFile(database);
  await applyMigrations(database, drizzleDir([INIT]));
  const next = drizzleDir([INIT, ADD_COLUMN]);

  assert.deepEqual(await pendingTags(database, next), ["0001_add_done"]);
  await applyMigrations(database, next);

  assert.deepEqual(values(database, "SELECT body FROM notes"), ["from migration"]);
  assert.deepEqual(values(database, "SELECT done FROM notes"), [0]);
  assert.deepEqual(values(database, "SELECT count(*) FROM __drizzle_migrations"), [2]);
});

test("a migration that fails changes nothing", async () => {
  const database = databasePath();
  await ensureDatabaseFile(database);
  await applyMigrations(database, drizzleDir([INIT]));
  const broken: Migration = {
    tag: "0001_broken",
    when: 2000,
    sql: "CREATE TABLE extra (id integer);\n--> statement-breakpoint\nALTER TABLE missing ADD COLUMN x integer;",
  };

  await assert.rejects(applyMigrations(database, drizzleDir([INIT, broken])));

  assert.deepEqual(values(database, "SELECT name FROM sqlite_master WHERE name = 'extra'"), []);
  assert.equal(await lastAppliedMillis(database), 1000);
});

test("a migration that rebuilds a table keeps the rows that reference it", async () => {
  const database = databasePath();
  await ensureDatabaseFile(database);
  const schema: Migration = {
    tag: "0000_schema",
    when: 1000,
    sql: [
      "CREATE TABLE authors (id integer PRIMARY KEY, name text);",
      "CREATE TABLE posts (id integer PRIMARY KEY, author_id integer NOT NULL REFERENCES authors(id) ON DELETE CASCADE);",
      "INSERT INTO authors (id, name) VALUES (1, 'ada');",
      "INSERT INTO posts (id, author_id) VALUES (10, 1), (11, 1);",
    ].join("\n--> statement-breakpoint\n"),
  };
  // The shape drizzle-kit generates when SQLite cannot alter a column in place.
  const rebuild: Migration = {
    tag: "0001_rebuild_authors",
    when: 2000,
    sql: [
      "PRAGMA foreign_keys=OFF;",
      "CREATE TABLE __new_authors (id integer PRIMARY KEY, name text NOT NULL);",
      "INSERT INTO __new_authors (id, name) SELECT id, name FROM authors;",
      "DROP TABLE authors;",
      "ALTER TABLE __new_authors RENAME TO authors;",
      "PRAGMA foreign_keys=ON;",
    ].join("\n--> statement-breakpoint\n"),
  };
  await applyMigrations(database, drizzleDir([schema]));

  const result = await applyMigrations(database, drizzleDir([schema, rebuild]));

  assert.deepEqual(result, { foreignKeyViolations: 0 });
  assert.deepEqual(values(database, "SELECT id FROM posts ORDER BY id"), [10, 11]);
  assert.deepEqual(values(database, "SELECT name FROM authors"), ["ada"]);
});

test("pending migrations follow the migrator's timestamp rule", () => {
  const journal = [
    { idx: 0, when: 1000, tag: "0000_init" },
    { idx: 1, when: 2000, tag: "0001_add_notes" },
    { idx: 2, when: 3000, tag: "0002_add_index" },
  ];
  const tags = (last: number | null) => pendingMigrations(journal, last).map((entry) => entry.tag);

  assert.deepEqual(tags(null), ["0000_init", "0001_add_notes", "0002_add_index"]);
  assert.deepEqual(tags(1000), ["0001_add_notes", "0002_add_index"]);
  assert.deepEqual(tags(2500), ["0002_add_index"]);
  assert.deepEqual(tags(3000), []);
});

test("a journal tag that names a path is rejected before any file is read", async () => {
  const withTag = (tag: string) => JSON.stringify({ entries: [{ idx: 0, when: 1, tag }] });

  assert.deepEqual(parseJournal(withTag("0000_init")), [{ idx: 0, when: 1, tag: "0000_init" }]);
  for (const tag of ["../../secrets/secrets", "/etc/passwd", "a/b", "a.b", ""]) {
    assert.throws(() => parseJournal(withTag(tag)), JournalError, tag);
  }
  assert.throws(() => parseJournal("not json"), JournalError);
  assert.throws(() => parseJournal("{}"), JournalError);

  const database = databasePath();
  const directory = drizzleDir([{ ...INIT, tag: "0000_init" }]);
  writeFileSync(join(directory, "meta", "_journal.json"), withTag("../outside"));
  await assert.rejects(applyMigrations(database, directory), JournalError);
});

test("the pipeline's migrator runs as a separate process of user app", async () => {
  const database = databasePath();
  const runner = createProcessRunner({ userSwitch: "none", path: process.env.PATH ?? "" });
  const calls: string[] = [];
  const prod = createProdDatabase({
    database,
    runner: {
      ...runner,
      run: (spec) => {
        calls.push(spec.user);
        return runner.run(spec);
      },
    },
    childEnv: fakeChildEnv,
  });

  await prod.ensure();
  const migrations = drizzleDir([INIT, ADD_COLUMN]);
  assert.deepEqual(await prod.pending(migrations), ["0000_init", "0001_add_done"]);
  const output = await prod.migrate(migrations);

  assert.deepEqual(calls, ["app"]);
  assert.match(output, /Migrations applied/);
  assert.deepEqual(await prod.pending(migrations), []);
  assert.deepEqual(values(database, "SELECT body FROM notes"), ["from migration"]);
});

test("a failing migration process reports the SQLite error", async () => {
  const database = databasePath();
  const runner = createProcessRunner({ userSwitch: "none", path: process.env.PATH ?? "" });
  const prod = createProdDatabase({ database, runner, childEnv: fakeChildEnv });
  await prod.ensure();
  const broken: Migration = {
    tag: "0000_broken",
    when: 1000,
    sql: "ALTER TABLE missing ADD x int;",
  };

  await assert.rejects(prod.migrate(drizzleDir([broken])), /no such table: missing/);
  assert.equal(await lastAppliedMillis(database), null);
});

async function unpackedBackup(backup: string): Promise<string> {
  const copy = databasePath("copy.db");
  writeFileSync(copy, gunzipSync(readFileSync(backup)));
  return copy;
}

test("a backup is a gzip of a complete database, taken while it is in use", async () => {
  const database = await databaseWithNotes(["one", "two"]);
  const backups = join(tempDir(), "backups");
  const target = join(backups, `pre-${SHA_A}.db.gz`);
  const writer = openDatabase(database);
  writer.run("INSERT INTO notes (body) VALUES ('three')");

  await backupDatabase(database, target);
  writer.close();

  const copy = await unpackedBackup(target);
  assert.equal(await passesIntegrityCheck(copy), true);
  assert.deepEqual(values(copy, "SELECT body FROM notes ORDER BY id"), ["one", "two", "three"]);
  assert.deepEqual(readdirSync(backups), [`pre-${SHA_A}.db.gz`]);
  assert.equal(statSync(target).mode & 0o777, 0o600);
});

test("daily backups cover the databases that exist and never create a missing one", async () => {
  const prod = await databaseWithNotes(["prod row"]);
  const missingAuth = databasePath("auth.db");
  const backupsDir = join(tempDir(), "backups");
  const options = {
    backupsDir,
    databases: { app_prod: prod, auth: missingAuth, media_prod: databasePath("media.db") },
    now: new Date("2026-03-10T08:00:00Z"),
    keepDays: 7,
  };

  const first = await runDailyBackups(options);
  const second = await runDailyBackups(options);

  assert.deepEqual(first, ["daily/app_prod-2026-03-10.db.gz"]);
  assert.deepEqual(second, []);
  assert.equal(existsSync(missingAuth), false);

  const auth = await databaseWithNotes(["auth row"]);
  const third = await runDailyBackups({ ...options, databases: { ...options.databases, auth } });
  assert.deepEqual(third, ["daily/auth-2026-03-10.db.gz"]);
  const copy = await unpackedBackup(join(backupsDir, "daily", "auth-2026-03-10.db.gz"));
  assert.deepEqual(values(copy, "SELECT body FROM notes"), ["auth row"]);
});

test("daily backups past seven days are deleted; other backups stay", async () => {
  const prod = await databaseWithNotes(["row"]);
  const backupsDir = join(tempDir(), "backups");
  mkdirSync(join(backupsDir, "daily"), { recursive: true });
  const old = [
    "daily/app_prod-2026-03-03.db.gz",
    "daily/auth-2026-02-20.db.gz",
    "daily/app_prod-2026-03-04.db.gz",
    `pre-${SHA_A}.db.gz`,
  ];
  for (const name of old) writeFileSync(join(backupsDir, name), "old");

  await runDailyBackups({
    backupsDir,
    databases: {
      app_prod: prod,
      auth: databasePath("auth.db"),
      media_prod: databasePath("media.db"),
    },
    now: new Date("2026-03-10T08:00:00Z"),
    keepDays: 7,
  });

  assert.deepEqual(readdirSync(join(backupsDir, "daily")).sort(), [
    "app_prod-2026-03-04.db.gz",
    "app_prod-2026-03-10.db.gz",
  ]);
  assert.equal(existsSync(join(backupsDir, `pre-${SHA_A}.db.gz`)), true);
});

test("retention selects only daily backups older than the limit", () => {
  const names = [
    "daily/app_prod-2026-03-10.db.gz",
    "daily/auth-2026-03-10.db.gz",
    "daily/app_prod-2026-03-04.db.gz",
    "daily/app_prod-2026-03-03.db.gz",
    "daily/auth-2026-02-20.db.gz",
    `pre-${SHA_A}.db.gz`,
    "daily/notes.txt",
  ];

  assert.deepEqual(expiredDailyBackups(names, "2026-03-10", 7), [
    "daily/app_prod-2026-03-03.db.gz",
    "daily/auth-2026-02-20.db.gz",
  ]);
});

test("the backup list holds known names only and marks what can be restored", async () => {
  const backupsDir = join(tempDir(), "backups");
  mkdirSync(join(backupsDir, "daily"), { recursive: true });
  const names = [
    `pre-${SHA_A}.db.gz`,
    "daily/app_prod-2026-03-10.db.gz",
    "daily/auth-2026-03-10.db.gz",
    "stray.txt",
    `pre-${SHA_A}.db.gz.partial`,
  ];
  names.forEach((name, index) => {
    const file = join(backupsDir, name);
    writeFileSync(file, "x");
    utimesSync(file, 1000 + index, 1000 + index);
  });

  const list = await listBackups(backupsDir);

  assert.deepEqual(
    list.map((backup) => [backup.name, backup.restorable]),
    [
      ["daily/auth-2026-03-10.db.gz", false],
      ["daily/app_prod-2026-03-10.db.gz", true],
      [`pre-${SHA_A}.db.gz`, true],
    ],
  );
  assert.equal(isRestorable("../../etc/passwd"), false);
});

// Files next to the database other than the database and its SQLite sidecar files.
function leftovers(database: string): string[] {
  const names = readdirSync(join(database, ".."));
  return names.filter((name) => !["app.db", "app.db-wal", "app.db-shm"].includes(name));
}

type RestoreSetup = { database: string; backup: string; events: string[] };

async function restoreSetup(): Promise<RestoreSetup> {
  const database = await databaseWithNotes(["before the backup"]);
  const backup = join(tempDir(), "backups", `pre-${SHA_A}.db.gz`);
  await backupDatabase(database, backup);
  withDatabase(database, (connection) =>
    connection.run("UPDATE notes SET body = 'written after the backup'"),
  );
  return { database, backup, events: [] };
}

function restore(setup: RestoreSetup, backup = setup.backup): Promise<void> {
  return restoreDatabase({
    backup,
    database: setup.database,
    stopReleases: async () => {
      const current = values(setup.database, "SELECT body FROM notes");
      setup.events.push(`stop:${current.join()}`);
    },
    startRelease: async () => {
      const current = values(setup.database, "SELECT body FROM notes");
      setup.events.push(`start:${current.join()}`);
    },
  });
}

test("a restore replaces the data with the backup while the release is stopped", async () => {
  const setup = await restoreSetup();
  // A release that was killed can leave a write-ahead log behind.
  writeFileSync(`${setup.database}-wal`, "stale log of the old database");
  writeFileSync(`${setup.database}-shm`, "stale index");

  // The stale files make the old database unreadable here, so only record the order.
  await restoreDatabase({
    backup: setup.backup,
    database: setup.database,
    stopReleases: async () => {
      setup.events.push("stop");
    },
    startRelease: async () => {
      const current = values(setup.database, "SELECT body FROM notes");
      setup.events.push(`start:${current.join()}`);
    },
  });

  assert.deepEqual(setup.events, ["stop", "start:before the backup"]);
  assert.deepEqual(values(setup.database, "SELECT body FROM notes"), ["before the backup"]);
  assert.equal(statSync(setup.database).mode & 0o777, 0o660);
  assert.equal(await passesIntegrityCheck(setup.database), true);
  assert.deepEqual(leftovers(setup.database), []);
});

test("a backup that cannot be unpacked or fails the integrity check leaves the data untouched", async () => {
  const setup = await restoreSetup();
  const directory = join(setup.backup, "..");
  const good = gunzipSync(readFileSync(setup.backup));
  const damaged = Buffer.from(good);
  damaged.fill(0xff, 100, 4096);
  const corrupt: Record<string, Buffer> = {
    "not-gzip": Buffer.from("this is not a gzip file"),
    "garbage-inside": gzipSync(Buffer.from("not a database at all, just text".repeat(200))),
    "damaged-pages": gzipSync(damaged),
    "truncated-gzip": readFileSync(setup.backup).subarray(0, 200),
    empty: gzipSync(Buffer.alloc(0)),
  };

  for (const [name, content] of Object.entries(corrupt)) {
    const file = join(directory, `${name}.db.gz`);
    writeFileSync(file, content);

    await assert.rejects(restore(setup, file), RestoreError, name);
  }

  assert.deepEqual(setup.events, []);
  assert.deepEqual(values(setup.database, "SELECT body FROM notes"), ["written after the backup"]);
  assert.deepEqual(leftovers(setup.database), []);
});

test("the release is started again even when replacing the file fails", async () => {
  const setup = await restoreSetup();

  await assert.rejects(
    restoreDatabase({
      backup: setup.backup,
      database: setup.database,
      stopReleases: async () => {
        setup.events.push("stop");
        throw new Error("could not stop");
      },
      startRelease: async () => {
        setup.events.push("start");
      },
    }),
  );
  assert.deepEqual(values(setup.database, "SELECT body FROM notes"), ["written after the backup"]);
});

test("the auth secret is generated once and kept across boots", async () => {
  const file = join(tempDir(), "secrets.json");

  const first = await ensureSecrets(file);
  const second = await ensureSecrets(file);

  assert.match(first.authSecret, /^[0-9a-f]{64}$/);
  assert.deepEqual(second, first);
  assert.deepEqual(Object.keys(JSON.parse(readFileSync(file, "utf8"))), ["authSecret"]);
  assert.equal(statSync(file).mode & 0o777, 0o600);
});

function mediaDatabase(rows: Array<[string, number, string | null]>): string {
  const database = databasePath("media.db");
  withDatabase(database, (connection) => {
    connection.run(
      "CREATE TABLE images (id text PRIMARY KEY, owner text, type text, width integer, height integer, bytes integer NOT NULL, created text, deleted text)",
    );
    for (const row of rows) {
      connection.query("INSERT INTO images (id, bytes, deleted) VALUES (?, ?, ?)").run(...row);
    }
  });
  return database;
}

test("the daily backup includes the production media database when it exists", async () => {
  const prod = await databaseWithNotes(["row"]);
  const media = mediaDatabase([["a", 100, null]]);
  const backupsDir = join(tempDir(), "backups");
  const options = {
    backupsDir,
    now: new Date("2026-03-10T08:00:00Z"),
    keepDays: 7,
  };
  const missing = databasePath("missing.db");

  const without = await runDailyBackups({
    ...options,
    databases: { app_prod: prod, auth: missing, media_prod: missing },
  });
  const withMedia = await runDailyBackups({
    ...options,
    databases: { app_prod: prod, auth: missing, media_prod: media },
  });

  assert.deepEqual(without, ["daily/app_prod-2026-03-10.db.gz"]);
  assert.equal(existsSync(missing), false);
  assert.deepEqual(withMedia, ["daily/media_prod-2026-03-10.db.gz"]);
  const copy = await unpackedBackup(join(backupsDir, "daily", "media_prod-2026-03-10.db.gz"));
  assert.deepEqual(values(copy, "SELECT bytes FROM images"), [100]);
  assert.equal(isRestorable("daily/media_prod-2026-03-10.db.gz"), false);
  assert.deepEqual(expiredDailyBackups(["daily/media_prod-2026-03-01.db.gz"], "2026-03-10", 7), [
    "daily/media_prod-2026-03-01.db.gz",
  ]);
});

test("media usage counts the images that are not deleted", () => {
  const media = mediaDatabase([
    ["a", 1000, null],
    ["b", 2500, null],
    ["c", 999999, "2026-03-01T00:00:00Z"],
  ]);

  assert.deepEqual(readMediaUsage(media), { images: 2, bytes: 3500 });
  assert.deepEqual(readMediaUsage(mediaDatabase([])), { images: 0, bytes: 0 });
});

test("media usage is zero without a database and unknown when it cannot be read", () => {
  const missing = databasePath("media.db");
  const broken = databasePath("broken.db");
  writeFileSync(broken, "this is not a database");
  const otherSchema = databasePath("other.db");
  withDatabase(otherSchema, (connection) => connection.run("CREATE TABLE t (id integer)"));

  assert.deepEqual(readMediaUsage(missing), { images: 0, bytes: 0 });
  assert.equal(existsSync(missing), false);
  assert.equal(readMediaUsage(broken), null);
  assert.equal(readMediaUsage(otherSchema), null);
});
