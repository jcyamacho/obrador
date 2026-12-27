import { existsSync } from "node:fs";
import { rename, rm } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";
import { openUntrustedFile } from "@/files.ts";
import { errorMessage, moduleLogger } from "@/logging.ts";
import type { ChildEnv } from "@/process/child-env.ts";
import type { ProcessRunner } from "@/process/runner.ts";
import {
  compressTo,
  expiredPreRestoreBackups,
  listBackups,
  preRestoreBackupName,
} from "./backup.ts";
import { pendingMigrations, readJournal, skippedMessage, skippedMigrations } from "./migrations.ts";
import { restoreDatabase } from "./restore.ts";
import { removeDatabaseFiles, writeAheadLog } from "./sqlite.ts";

const log = moduleLogger("production-database");

// Where the data that a restore replaced is now, or null when there was no data.
export type ReplacedData = { kind: "backup"; name: string } | { kind: "file"; path: string } | null;

export type RestoreRequest = {
  // A file inside the backups directory, already validated by name.
  backup: string;
  now: Date;
  // Ends every process of the app, because they have the database open.
  stopReleases(): Promise<void>;
  startRelease(): Promise<void>;
};

// What the deployer does with the production database.
export interface ProdDatabase {
  // Creates the database file with the group and mode that let user `app` write it.
  ensure(): Promise<void>;
  // Tags of the migrations in the release that are not applied yet. Fails when the migrator would
  // skip one of them.
  pending(drizzleDir: string): Promise<string[]>;
  // Applies the pending migrations and returns the output of the migrator. They run in one
  // transaction, so a migrator that is stopped leaves the database as it was.
  migrate(drizzleDir: string, signal?: AbortSignal): Promise<string>;
  backup(target: string, signal?: AbortSignal): Promise<void>;
  restore(request: RestoreRequest): Promise<ReplacedData>;
}

const MIGRATE_SCRIPT = fileURLToPath(new URL("../bin/migrate.ts", import.meta.url));
const DATABASE_SCRIPT = fileURLToPath(new URL("../bin/prod-database.ts", import.meta.url));

const appliedSchema = z.array(z.number());

export type ProdDatabaseOptions = {
  database: string;
  backupsDir: string;
  runner: ProcessRunner;
  childEnv: ChildEnv;
};

// The app owns the directory of the database and can put a symbolic link in place of the file.
// So the deployer never opens the database itself: a process of user `app` does, and the
// deployer reads only the copy that it made, as an untrusted file.
export function createProdDatabase(options: ProdDatabaseOptions): ProdDatabase {
  const { database, backupsDir } = options;
  let turn: Promise<unknown> = Promise.resolve();

  // A backup must not open the database while a restore replaces its files.
  function inTurn<T>(work: () => Promise<T>): Promise<T> {
    const result = turn.then(work);
    turn = result.catch(() => undefined);
    return result;
  }

  async function runAsApp(script: string, args: string[], signal?: AbortSignal) {
    const result = await options.runner.run({
      user: "app",
      // The Bun binary that runs the deployer, so the child does not depend on PATH.
      command: process.execPath,
      args: [script, ...args],
      cwd: dirname(database),
      env: options.childEnv.plain("app"),
      signal,
    });
    if (result.code !== 0) {
      const detail = result.output.trim().slice(-2000);
      const fallback = `${basename(script)} exited with code ${result.code}.`;
      throw new Error(detail === "" ? fallback : detail);
    }
    return result;
  }

  async function takeBackup(target: string, signal?: AbortSignal): Promise<void> {
    // Named after the backup, so the next try removes what an interrupted one left.
    const snapshot = `${database}.${basename(target)}.snapshot`;
    await rm(snapshot, { force: true });

    try {
      await runAsApp(DATABASE_SCRIPT, ["snapshot", database, snapshot], signal);
      const copy = await openUntrustedFile(snapshot, Number.MAX_SAFE_INTEGER);
      const { size } = await copy.stat();
      // The app could make the file grow while it is read.
      await compressTo(target, copy.createReadStream({ end: Math.max(size - 1, 0) }));
    } finally {
      await rm(snapshot, { force: true });
    }
  }

  // A damaged database cannot be backed up, and that is when a restore is needed most. So its
  // files are kept.
  async function setAside(): Promise<string> {
    const path = `${database}.replaced`;
    await removeDatabaseFiles(path);
    await rename(database, path);
    // The newest writes can still be in the write-ahead log.
    if (existsSync(writeAheadLog(database))) {
      await rename(writeAheadLog(database), writeAheadLog(path));
    }
    return path;
  }

  async function keepCurrent(now: Date): Promise<ReplacedData> {
    if (!existsSync(database)) return null;

    const name = preRestoreBackupName(now);
    try {
      await takeBackup(join(backupsDir, name));
    } catch (error) {
      const path = await setAside();
      log.error(
        "The data before the restore could not be backed up, so it is in {path}: {message}",
        {
          path,
          message: errorMessage(error),
        },
      );
      return { kind: "file", path };
    }

    const backups = await listBackups(backupsDir);
    const expired = expiredPreRestoreBackups(backups.map((backup) => backup.name));
    for (const old of expired) await rm(join(backupsDir, old), { force: true });
    return { kind: "backup", name };
  }

  async function restore(request: RestoreRequest): Promise<ReplacedData> {
    let replaced: ReplacedData = null;
    await restoreDatabase({
      backup: request.backup,
      database,
      stagingDir: backupsDir,
      stopReleases: request.stopReleases,
      keepCurrent: async () => {
        replaced = await keepCurrent(request.now);
      },
      startRelease: request.startRelease,
    });
    return replaced;
  }

  return {
    async ensure() {
      await runAsApp(DATABASE_SCRIPT, ["ensure", database]);
    },

    async pending(drizzleDir) {
      const journal = await readJournal(drizzleDir);
      const answer = await runAsApp(DATABASE_SCRIPT, ["applied-migrations", database]);
      const applied = appliedSchema.parse(JSON.parse(answer.stdout));

      const skipped = skippedMigrations(journal, applied);
      if (skipped.length > 0) throw new Error(skippedMessage(skipped));
      return pendingMigrations(journal, applied).map((entry) => entry.tag);
    },

    // Migration SQL is written by the agent. Inside the deployer it could ATTACH the auth
    // database or write files as `obrador`. As `app` it can reach exactly what the release
    // itself can.
    async migrate(drizzleDir, signal) {
      const result = await runAsApp(MIGRATE_SCRIPT, [database, drizzleDir], signal);
      return result.output.trim();
    },

    backup: (target, signal) => inTurn(() => takeBackup(target, signal)),
    restore: (request) => inTurn(() => restore(request)),
  };
}
