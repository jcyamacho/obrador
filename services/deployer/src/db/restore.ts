import { randomBytes } from "node:crypto";
import { createReadStream, createWriteStream } from "node:fs";
import { rename, rm } from "node:fs/promises";
import { pipeline } from "node:stream/promises";
import { createGunzip } from "node:zlib";
import {
  passesIntegrityCheck,
  removeDatabaseFiles,
  shareWithDirectoryGroup,
  sidecarFiles,
} from "./sqlite.ts";

export class RestoreError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "RestoreError";
  }
}

export type RestoreOptions = {
  // A file inside the backups directory, already validated by name.
  backup: string;
  database: string;
  // Every process that has the database open must stop before the file is replaced.
  stopReleases(): Promise<void>;
  startRelease(): Promise<void>;
};

async function unpack(backup: string, staged: string): Promise<void> {
  try {
    const output = createWriteStream(staged, { mode: 0o600 });
    await pipeline(createReadStream(backup), createGunzip(), output);
  } catch {
    throw new RestoreError("The backup could not be unpacked. The current data was not changed.");
  }
}

// The backup is unpacked next to the database and checked before anything is stopped, so a
// broken backup never costs the current data.
export async function restoreDatabase(options: RestoreOptions): Promise<void> {
  const suffix = randomBytes(6).toString("hex");
  const staged = `${options.database}.restore-${suffix}`;

  try {
    await unpack(options.backup, staged);
    const sound = await passesIntegrityCheck(staged);
    if (!sound) {
      throw new RestoreError(
        "The backup failed the integrity check. The current data was not changed.",
      );
    }
    // The check may have left -wal and -shm files for the staged name.
    for (const file of sidecarFiles(staged)) await rm(file, { force: true });
  } catch (error) {
    await removeDatabaseFiles(staged);
    throw error;
  }

  await options.stopReleases();
  try {
    // The old write-ahead log goes first: SQLite would replay it into the restored file.
    for (const file of sidecarFiles(options.database)) await rm(file, { force: true });
    await rename(staged, options.database);
    await shareWithDirectoryGroup(options.database);
  } finally {
    await removeDatabaseFiles(staged);
    await options.startRelease();
  }
}
