import { existsSync } from "node:fs";
import { rm } from "node:fs/promises";
import { join } from "node:path";
import { errorMessage, moduleLogger } from "@/logging.ts";
import {
  BACKED_UP_DATABASES,
  type BackedUpDatabase,
  dailyBackupName,
  namesIn,
  parseBackupName,
  utcDate,
} from "./backup.ts";

const log = moduleLogger("daily-backups");

export type BackupSource = { file: string; backup(target: string): Promise<void> };

export type BackupFailure = { database: BackedUpDatabase; message: string };

export type DailyBackupOptions = {
  backupsDir: string;
  sources: Record<BackedUpDatabase, BackupSource>;
  now: Date;
  keep: number;
};

export type DailyBackupResult = { created: string[]; failures: BackupFailure[] };

// The daily backups of each database past its newest `keep`. They are counted and not dated, so
// when backups fail for days, the last good ones stay.
export function expiredDailyBackups(names: readonly string[], keep: number): string[] {
  const datesNewestFirst = (database: BackedUpDatabase) =>
    names
      .map(parseBackupName)
      .filter((name) => name?.kind === "daily" && name.database === database)
      .map((name) => (name?.kind === "daily" ? name.date : ""))
      .sort()
      .reverse();

  return BACKED_UP_DATABASES.flatMap((database) =>
    datesNewestFirst(database)
      .slice(keep)
      .map((date) => dailyBackupName(database, date)),
  );
}

// Takes today's backups when they are missing and deletes the ones past retention. A database
// that does not exist yet is skipped, never created. One that fails does not stop the others.
export async function runDailyBackups(options: DailyBackupOptions): Promise<DailyBackupResult> {
  const today = utcDate(options.now);
  const existing = await namesIn(join(options.backupsDir, "daily"), "daily/");
  const created: string[] = [];
  const failures: BackupFailure[] = [];

  for (const database of BACKED_UP_DATABASES) {
    const name = dailyBackupName(database, today);
    const source = options.sources[database];
    if (existing.includes(name) || !existsSync(source.file)) continue;

    try {
      await source.backup(join(options.backupsDir, name));
      created.push(name);
    } catch (error) {
      failures.push({ database, message: errorMessage(error) });
    }
  }

  for (const name of expiredDailyBackups([...existing, ...created], options.keep)) {
    await rm(join(options.backupsDir, name), { force: true });
  }
  return { created, failures };
}

export interface DailyBackups {
  run(): Promise<void>;
  // What the last run could not back up.
  failures(): BackupFailure[];
}

export function createDailyBackups(
  options: Omit<DailyBackupOptions, "now"> & { now(): Date },
): DailyBackups {
  let failures: BackupFailure[] = [];
  let running = false;

  async function run(): Promise<void> {
    // A backup of a large database can take longer than the time between two runs.
    if (running) return;
    running = true;

    try {
      const result = await runDailyBackups({ ...options, now: options.now() });
      failures = result.failures;
      if (result.created.length > 0) {
        log.info("Daily backups written: {names}", { names: result.created.join(", ") });
      }
    } catch (error) {
      const message = errorMessage(error);
      failures = BACKED_UP_DATABASES.map((database) => ({ database, message }));
    } finally {
      running = false;
    }

    for (const { database, message } of failures) {
      log.error("Daily backup of {database} failed: {message}", { database, message });
    }
  }

  return { run, failures: () => failures };
}
