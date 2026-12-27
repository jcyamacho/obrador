import assert from "node:assert/strict";
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  statSync,
  symlinkSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { rm } from "node:fs/promises";
import { join } from "node:path";
import { test } from "bun:test";
import { gunzipSync, gzipSync } from "node:zlib";
import { backupDatabase, isRestorable, listBackups } from "@/db/backup.ts";
import {
  type BackupSource,
  createDailyBackups,
  expiredDailyBackups,
  runDailyBackups,
} from "@/db/daily-backups.ts";
import {
  appliedMigrations,
  applyMigrations,
  JournalError,
  parseJournal,
  pendingMigrations,
  readJournal,
} from "@/db/migrations.ts";
import { readMediaUsage } from "@/db/media.ts";
import { createProdDatabase, type ProdDatabase, type ReplacedData } from "@/db/prod.ts";
import { RestoreError } from "@/db/restore.ts";
import { ensureSecrets } from "@/db/secrets.ts";
import {
  ensureDatabaseFile,
  openDatabase,
  passesIntegrityCheck,
  removeDatabaseFiles,
  withDatabase,
} from "@/db/sqlite.ts";
import { type CommandSpec, createProcessRunner } from "@/process/runner.ts";
import { fakeChildEnv, SHA_A, tempDir } from "../helpers.ts";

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

// The real module over real processes. `afterRun` sees each command once it ended.
function prodDatabase(
  database: string,
  backupsDir: string,
  afterRun: (spec: CommandSpec) => unknown = () => undefined,
): ProdDatabase {
  const runner = createProcessRunner({ userSwitch: "none", path: process.env.PATH ?? "" });
  return createProdDatabase({
    database,
    backupsDir,
    runner: {
      ...runner,
      async run(spec) {
        const result = await runner.run(spec);
        await afterRun(spec);
        return result;
      },
    },
    childEnv: fakeChildEnv,
  });
}

async function pendingTags(database: string, directory: string): Promise<string[]> {
  const journal = await readJournal(directory);
  const applied = await appliedMigrations(database);
  return pendingMigrations(journal, applied).map((entry) => entry.tag);
}

const source = (file: string): BackupSource => ({
  file,
  backup: (target) => backupDatabase(file, target),
});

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

  assert.deepEqual(await appliedMigrations(database), []);
  assert.deepEqual(await pendingTags(database, migrations), ["0000_init", "0001_add_done"]);
  assert.equal(existsSync(database), false);

  await ensureDatabaseFile(database);
  assert.deepEqual(await pendingTags(database, migrations), ["0000_init", "0001_add_done"]);

  await applyMigrations(database, migrations);

  assert.deepEqual(await pendingTags(database, migrations), []);
  assert.deepEqual(await appliedMigrations(database), [1000, 2000]);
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
  assert.deepEqual(await appliedMigrations(database), [1000]);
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
  const tags = (applied: number[]) => pendingMigrations(journal, applied).map((entry) => entry.tag);

  assert.deepEqual(tags([]), ["0000_init", "0001_add_notes", "0002_add_index"]);
  assert.deepEqual(tags([1000]), ["0001_add_notes", "0002_add_index"]);
  assert.deepEqual(tags([1000, 2500]), ["0002_add_index"]);
  assert.deepEqual(tags([3000, 1000, 2000]), []);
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
  const calls: string[] = [];
  const prod = prodDatabase(database, tempDir(), (spec) => calls.push(spec.user));

  await prod.ensure();
  const migrations = drizzleDir([INIT, ADD_COLUMN]);
  assert.deepEqual(await prod.pending(migrations), ["0000_init", "0001_add_done"]);
  const output = await prod.migrate(migrations);

  assert.deepEqual(calls, ["app", "app", "app"]);
  assert.match(output, /Migrations applied/);
  assert.deepEqual(await prod.pending(migrations), []);
  assert.deepEqual(values(database, "SELECT body FROM notes"), ["from migration"]);
});

test("a migration that the migrator would skip fails instead of staying unapplied", async () => {
  const database = databasePath();
  const prod = prodDatabase(database, tempDir());
  const late: Migration = { tag: "0002_late", when: 1500, sql: "CREATE TABLE late (id integer);" };
  await prod.ensure();
  await prod.migrate(drizzleDir([INIT, ADD_COLUMN]));

  await assert.rejects(prod.pending(drizzleDir([INIT, ADD_COLUMN, late])), /0002_late/);

  // In a database that has none of them yet, all are applied.
  const empty = prodDatabase(databasePath("empty.db"), tempDir());
  await empty.ensure();
  assert.equal((await empty.pending(drizzleDir([INIT, ADD_COLUMN, late]))).length, 3);
});

test("a failing migration process reports the SQLite error", async () => {
  const database = databasePath();
  const prod = prodDatabase(database, tempDir());
  await prod.ensure();
  const broken: Migration = {
    tag: "0000_broken",
    when: 1000,
    sql: "ALTER TABLE missing ADD x int;",
  };

  await assert.rejects(prod.migrate(drizzleDir([broken])), /no such table: missing/);
  assert.deepEqual(await appliedMigrations(database), []);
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
    sources: {
      app_prod: source(prod),
      auth: source(missingAuth),
      media_prod: source(databasePath("media.db")),
    },
    now: new Date("2026-03-10T08:00:00Z"),
    keep: 7,
  };

  const first = await runDailyBackups(options);
  const second = await runDailyBackups(options);

  assert.deepEqual(first.created, ["daily/app_prod-2026-03-10.db.gz"]);
  assert.deepEqual(second, { created: [], failures: [] });
  assert.equal(existsSync(missingAuth), false);

  const auth = await databaseWithNotes(["auth row"]);
  const sources = { ...options.sources, auth: source(auth) };
  const third = await runDailyBackups({ ...options, sources });
  assert.deepEqual(third.created, ["daily/auth-2026-03-10.db.gz"]);
  const copy = await unpackedBackup(join(backupsDir, "daily", "auth-2026-03-10.db.gz"));
  assert.deepEqual(values(copy, "SELECT body FROM notes"), ["auth row"]);
});

test("the newest seven daily backups of each database are kept; other backups stay", async () => {
  const prod = await databaseWithNotes(["row"]);
  const backupsDir = join(tempDir(), "backups");
  mkdirSync(join(backupsDir, "daily"), { recursive: true });
  const days = ["03", "04", "05", "06", "07", "08", "09"];
  const old = [
    ...days.map((day) => `daily/app_prod-2026-03-${day}.db.gz`),
    "daily/auth-2026-02-20.db.gz",
    `pre-${SHA_A}.db.gz`,
  ];
  for (const name of old) writeFileSync(join(backupsDir, name), "old");
  const missing = source(databasePath("missing.db"));

  await runDailyBackups({
    backupsDir,
    sources: { app_prod: source(prod), auth: missing, media_prod: missing },
    now: new Date("2026-03-10T08:00:00Z"),
    keep: 7,
  });

  assert.deepEqual(readdirSync(join(backupsDir, "daily")).sort(), [
    ...[...days.slice(1), "10"].map((day) => `app_prod-2026-03-${day}.db.gz`),
    "auth-2026-02-20.db.gz",
  ]);
  assert.equal(existsSync(join(backupsDir, `pre-${SHA_A}.db.gz`)), true);
});

test("retention looks only at daily backups", () => {
  const names = [`pre-${SHA_A}.db.gz`, "daily/notes.txt", "daily/auth-2026-03-01.db.gz"];

  assert.deepEqual(expiredDailyBackups(names, 0), ["daily/auth-2026-03-01.db.gz"]);
});

test("a database that cannot be backed up is reported and does not stop the others", async () => {
  const broken = databasePath("broken.db");
  writeFileSync(broken, "this is not a database");
  const auth = await databaseWithNotes(["account"]);
  const backupsDir = join(tempDir(), "backups");
  const sources = {
    app_prod: source(broken),
    auth: source(auth),
    media_prod: source(databasePath("media.db")),
  };
  const now = () => new Date("2026-03-10T08:00:00Z");
  const daily = createDailyBackups({ backupsDir, sources, now, keep: 7 });

  await daily.run();
  assert.deepEqual(readdirSync(join(backupsDir, "daily")), ["auth-2026-03-10.db.gz"]);
  assert.deepEqual(
    daily.failures().map((failure) => failure.database),
    ["app_prod"],
  );

  sources.app_prod = source(auth);
  await daily.run();
  assert.deepEqual(daily.failures(), []);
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

type RestoreSetup = { database: string; backup: string; backupsDir: string; events: string[] };

async function restoreSetup(): Promise<RestoreSetup> {
  const database = await databaseWithNotes(["before the backup"]);
  const backupsDir = join(tempDir(), "backups");
  const backup = join(backupsDir, `pre-${SHA_A}.db.gz`);
  await backupDatabase(database, backup);
  withDatabase(database, (connection) =>
    connection.run("UPDATE notes SET body = 'written after the backup'"),
  );
  return { database, backup, backupsDir, events: [] };
}

function restore(
  setup: RestoreSetup,
  backup = setup.backup,
  now = "2026-03-10T08:00:00.123Z",
): Promise<ReplacedData> {
  return prodDatabase(setup.database, setup.backupsDir).restore({
    backup,
    now: new Date(now),
    stopReleases: async () => {
      setup.events.push("stop");
    },
    startRelease: async () => {
      const current = values(setup.database, "SELECT body FROM notes");
      setup.events.push(`start:${current.join()}`);
    },
  });
}

test("a restore replaces the data while the release is stopped and backs up what it replaces", async () => {
  const setup = await restoreSetup();

  const replaced = await restore(setup);

  assert.deepEqual(setup.events, ["stop", "start:before the backup"]);
  assert.equal(statSync(setup.database).mode & 0o777, 0o660);
  assert.equal(await passesIntegrityCheck(setup.database), true);
  assert.deepEqual(leftovers(setup.database), []);

  const name = "pre-restore-20260310T080000Z.db.gz";
  assert.deepEqual(replaced, { kind: "backup", name });
  assert.deepEqual(readdirSync(setup.backupsDir).sort(), [`pre-${SHA_A}.db.gz`, name]);
  assert.equal(isRestorable(name), true);
  const copy = await unpackedBackup(join(setup.backupsDir, name));
  assert.deepEqual(values(copy, "SELECT body FROM notes"), ["written after the backup"]);
});

test("only the three newest backups taken before a restore are kept", async () => {
  const setup = await restoreSetup();

  for (const day of [10, 11, 12, 13])
    await restore(setup, setup.backup, `2026-03-${day}T08:00:00Z`);

  assert.deepEqual(
    readdirSync(setup.backupsDir)
      .filter((name) => name.startsWith("pre-restore-"))
      .sort(),
    ["11", "12", "13"].map((day) => `pre-restore-202603${day}T080000Z.db.gz`),
  );
});

test("a damaged database can be replaced, and its data is kept with its newest writes", async () => {
  const setup = await restoreSetup();
  const live = openDatabase(setup.database);
  live.run("PRAGMA wal_checkpoint(TRUNCATE)");
  live.run("UPDATE notes SET body = 'only in the log'");
  const log = readFileSync(`${setup.database}-wal`);
  live.close(true);
  await removeDatabaseFiles(setup.database);
  writeFileSync(setup.database, "this is not a database");
  // A release that was killed can leave a write-ahead log behind.
  writeFileSync(`${setup.database}-wal`, log);

  const replaced = await restore(setup);

  const path = `${setup.database}.replaced`;
  assert.deepEqual(replaced, { kind: "file", path });
  // SQLite can move the writes from the log to the main file when it closes the database.
  const kept = [path, `${path}-wal`].filter((file) => existsSync(file));
  assert.ok(kept.some((file) => readFileSync(file).includes("only in the log")));
  assert.deepEqual(values(setup.database, "SELECT body FROM notes"), ["before the backup"]);
});

test("a backup that cannot be unpacked or fails the integrity check leaves the data untouched", async () => {
  const setup = await restoreSetup();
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
    const file = join(setup.backupsDir, `${name}.db.gz`);
    writeFileSync(file, content);

    await assert.rejects(restore(setup, file), RestoreError, name);
  }

  assert.deepEqual(setup.events, []);
  assert.deepEqual(values(setup.database, "SELECT body FROM notes"), ["written after the backup"]);
  assert.deepEqual(leftovers(setup.database), []);
  assert.deepEqual(
    readdirSync(setup.backupsDir).filter((name) => !name.endsWith(".db.gz")),
    [],
  );
});

test("a restore reports why it failed, also when the release does not start afterwards", async () => {
  const setup = await restoreSetup();

  await assert.rejects(
    prodDatabase(setup.database, setup.backupsDir).restore({
      backup: setup.backup,
      now: new Date(),
      stopReleases: async () => {
        throw new Error("could not stop");
      },
      startRelease: async () => {
        throw new Error("could not start");
      },
    }),
    /could not stop/,
  );
});

test("the release is started again even when replacing the file fails", async () => {
  const setup = await restoreSetup();

  await assert.rejects(
    prodDatabase(setup.database, setup.backupsDir).restore({
      backup: setup.backup,
      now: new Date(),
      stopReleases: async () => {
        throw new Error("could not stop");
      },
      startRelease: async () => {
        setup.events.push("start");
      },
    }),
    /could not stop/,
  );

  assert.deepEqual(setup.events, ["start"]);
  assert.deepEqual(values(setup.database, "SELECT body FROM notes"), ["written after the backup"]);
});

test("the production database is opened only by processes of user app", async () => {
  const database = await databaseWithNotes(["row"]);
  const users: string[] = [];
  const prod = prodDatabase(database, tempDir(), (spec) => users.push(spec.user));

  await prod.ensure();
  await prod.pending(drizzleDir([INIT]));
  await prod.backup(join(tempDir(), "daily", "copy.db.gz"));

  assert.deepEqual(users, ["app", "app", "app"]);
});

test("a copy that the app replaced with a link does not reach the backup", async () => {
  const database = await databaseWithNotes(["row"]);
  const secret = join(tempDir(), "auth.db");
  writeFileSync(secret, "accounts");
  const target = join(tempDir(), "copy.db.gz");
  const prod = prodDatabase(database, tempDir(), async (spec) => {
    const copy = spec.args.at(-1) as string;
    await rm(copy, { force: true });
    symlinkSync(secret, copy);
  });

  await assert.rejects(prod.backup(target));

  assert.equal(existsSync(target), false);
  assert.equal(readFileSync(secret, "utf8"), "accounts");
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
    keep: 7,
  };
  const missing = databasePath("missing.db");

  const without = await runDailyBackups({
    ...options,
    sources: { app_prod: source(prod), auth: source(missing), media_prod: source(missing) },
  });
  const withMedia = await runDailyBackups({
    ...options,
    sources: { app_prod: source(prod), auth: source(missing), media_prod: source(media) },
  });

  assert.deepEqual(without.created, ["daily/app_prod-2026-03-10.db.gz"]);
  assert.equal(existsSync(missing), false);
  assert.deepEqual(withMedia.created, ["daily/media_prod-2026-03-10.db.gz"]);
  const copy = await unpackedBackup(join(backupsDir, "daily", "media_prod-2026-03-10.db.gz"));
  assert.deepEqual(values(copy, "SELECT bytes FROM images"), [100]);
  assert.equal(isRestorable("daily/media_prod-2026-03-10.db.gz"), false);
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
