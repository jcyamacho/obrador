import { createReadStream, createWriteStream } from "node:fs";
import { mkdir, readdir, rename, rm, stat } from "node:fs/promises";
import { dirname, join } from "node:path";
import type { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { createGzip } from "node:zlib";
import { isReleaseId } from "@/release-id.ts";
import { snapshotDatabase } from "./sqlite.ts";

export const BACKED_UP_DATABASES = ["app_prod", "auth", "media_prod"] as const;
export type BackedUpDatabase = (typeof BACKED_UP_DATABASES)[number];

export type BackupName =
  | { kind: "pre-migration"; release: string }
  | { kind: "pre-restore"; time: string }
  | { kind: "daily"; database: BackedUpDatabase; date: string };

const PRE_MIGRATION = /^pre-([0-9a-z]+)\.db\.gz$/;
const PRE_RESTORE = /^pre-restore-([0-9]{8}T[0-9]{6}Z)\.db\.gz$/;
const DAILY = /^daily\/(app_prod|auth|media_prod)-([0-9]{4}-[0-9]{2}-[0-9]{2})\.db\.gz$/;

export function preMigrationBackupName(release: string): string {
  return `pre-${release}.db.gz`;
}

// The data that a restore replaced.
export function preRestoreBackupName(now: Date): string {
  const time = now
    .toISOString()
    .replace(/\.[0-9]+/, "")
    .replaceAll(/[-:]/g, "");
  return `pre-restore-${time}.db.gz`;
}

const PRE_RESTORE_KEEP = 3;

// The backups taken before a restore, past the newest ones.
export function expiredPreRestoreBackups(names: readonly string[]): string[] {
  const oldestFirst = names.filter((name) => PRE_RESTORE.test(name)).sort();
  return oldestFirst.slice(0, -PRE_RESTORE_KEEP);
}

export function dailyBackupName(database: BackedUpDatabase, date: string): string {
  return `daily/${database}-${date}.db.gz`;
}

// The only names that may be joined to the backups directory.
export function parseBackupName(name: string): BackupName | null {
  const pre = PRE_MIGRATION.exec(name);
  if (pre !== null && isReleaseId(pre[1])) return { kind: "pre-migration", release: pre[1] };

  const preRestore = PRE_RESTORE.exec(name);
  if (preRestore !== null) return { kind: "pre-restore", time: preRestore[1] as string };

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
  return parsed !== null && (parsed.kind !== "daily" || parsed.database === "app_prod");
}

export function utcDate(now: Date): string {
  return now.toISOString().slice(0, 10);
}

// The backup only gets its final name once the compressed copy is complete.
export async function compressTo(target: string, copy: Readable): Promise<void> {
  const partial = `${target}.partial`;
  await mkdir(dirname(target), { recursive: true, mode: 0o700 });

  try {
    await pipeline(copy, createGzip(), createWriteStream(partial, { mode: 0o600 }));
    await rename(partial, target);
  } finally {
    await rm(partial, { force: true });
  }
}

// For a database in a directory that only the deployer's user can write. The production app
// database is not one of them: see `createProdDatabase`.
export async function backupDatabase(database: string, target: string): Promise<void> {
  const snapshot = `${target}.snapshot`;
  await mkdir(dirname(target), { recursive: true, mode: 0o700 });
  await rm(snapshot, { force: true });

  try {
    snapshotDatabase(database, snapshot);
    await compressTo(target, createReadStream(snapshot));
  } finally {
    await rm(snapshot, { force: true });
  }
}

export type BackupInfo = { name: string; bytes: number; modifiedAt: string; restorable: boolean };

export async function namesIn(directory: string, prefix: string): Promise<string[]> {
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
