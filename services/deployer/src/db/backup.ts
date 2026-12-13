import { createReadStream, createWriteStream, existsSync } from "node:fs";
import { mkdir, readdir, rename, rm, stat } from "node:fs/promises";
import { dirname, join } from "node:path";
import { pipeline } from "node:stream/promises";
import { createGzip } from "node:zlib";
import { isReleaseId } from "../release-id.ts";
import { withDatabase } from "./sqlite.ts";

export type BackedUpDatabase = "app_prod" | "auth" | "media_prod";

export type BackupName =
  | { kind: "pre-migration"; release: string }
  | { kind: "daily"; database: BackedUpDatabase; date: string };

const PRE_MIGRATION = /^pre-([0-9a-z]+)\.db\.gz$/;
const DAILY = /^daily\/(app_prod|auth|media_prod)-([0-9]{4}-[0-9]{2}-[0-9]{2})\.db\.gz$/;

export function preMigrationBackupName(release: string): string {
  return `pre-${release}.db.gz`;
}

export function dailyBackupName(database: BackedUpDatabase, date: string): string {
  return `daily/${database}-${date}.db.gz`;
}

// The only names that may be joined to the backups directory.
export function parseBackupName(name: string): BackupName | null {
  const pre = PRE_MIGRATION.exec(name);
  if (pre !== null && isReleaseId(pre[1])) return { kind: "pre-migration", release: pre[1] };

  const daily = DAILY.exec(name);
  if (daily !== null) {
    const database = daily[1] as BackedUpDatabase;
    return { kind: "daily", database, date: daily[2] as string };
  }
  return null;
}

// Only backups of the production app database can be restored from the panel.
export function isRestorable(name: string): boolean {
  const parsed = parseBackupName(name);
  return parsed !== null && (parsed.kind === "pre-migration" || parsed.database === "app_prod");
}

export function utcDate(now: Date): string {
  return now.toISOString().slice(0, 10);
}

// Daily backup names older than `keepDays` days, counting today as day one.
export function expiredDailyBackups(
  names: readonly string[],
  today: string,
  keepDays: number,
): string[] {
  const cutoff = new Date(`${today}T00:00:00Z`);
  cutoff.setUTCDate(cutoff.getUTCDate() - (keepDays - 1));
  const oldest = utcDate(cutoff);

  return names.filter((name) => {
    const parsed = parseBackupName(name);
    return parsed?.kind === "daily" && parsed.date < oldest;
  });
}

// `VACUUM INTO` writes a consistent copy while other connections keep using the database. The
// backup only gets its final name once the compressed copy is complete.
export async function backupDatabase(database: string, target: string): Promise<void> {
  const snapshot = `${target}.snapshot`;
  const partial = `${target}.partial`;
  await mkdir(dirname(target), { recursive: true, mode: 0o700 });
  await rm(snapshot, { force: true });

  try {
    withDatabase(database, (connection) => connection.query("VACUUM INTO ?").run(snapshot));
    const compressed = createWriteStream(partial, { mode: 0o600 });
    await pipeline(createReadStream(snapshot), createGzip(), compressed);
    await rename(partial, target);
  } finally {
    await rm(snapshot, { force: true });
    await rm(partial, { force: true });
  }
}

export type BackupInfo = { name: string; bytes: number; modifiedAt: string; restorable: boolean };

async function namesIn(directory: string, prefix: string): Promise<string[]> {
  try {
    const entries = await readdir(directory, { withFileTypes: true });
    return entries.filter((entry) => entry.isFile()).map((entry) => `${prefix}${entry.name}`);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw error;
  }
}

export async function listBackups(backupsDir: string): Promise<BackupInfo[]> {
  const top = await namesIn(backupsDir, "");
  const daily = await namesIn(join(backupsDir, "daily"), "daily/");
  const names = [...top, ...daily].filter((name) => parseBackupName(name) !== null);

  const infos = await Promise.all(
    names.map(async (name) => {
      const info = await stat(join(backupsDir, name));
      return {
        name,
        bytes: info.size,
        modifiedAt: info.mtime.toISOString(),
        restorable: isRestorable(name),
      };
    }),
  );
  return infos.sort((a, b) => b.modifiedAt.localeCompare(a.modifiedAt));
}

export type DailyBackupOptions = {
  backupsDir: string;
  databases: Record<BackedUpDatabase, string>;
  now: Date;
  keepDays: number;
};

// Takes today's backups when they are missing and deletes the ones past retention. A database
// that does not exist yet is skipped, never created. Returns the names it created.
export async function runDailyBackups(options: DailyBackupOptions): Promise<string[]> {
  const today = utcDate(options.now);
  const existing = await namesIn(join(options.backupsDir, "daily"), "daily/");
  const created: string[] = [];

  for (const database of ["app_prod", "auth", "media_prod"] as const) {
    const name = dailyBackupName(database, today);
    const source = options.databases[database];
    if (existing.includes(name) || !existsSync(source)) continue;

    await backupDatabase(source, join(options.backupsDir, name));
    created.push(name);
  }

  for (const name of expiredDailyBackups(existing, today, options.keepDays)) {
    await rm(join(options.backupsDir, name), { force: true });
  }
  return created;
}
