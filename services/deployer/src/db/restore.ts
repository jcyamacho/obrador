import { randomBytes } from "node:crypto";
import { createReadStream, createWriteStream } from "node:fs";
import { rename, rm } from "node:fs/promises";
import { dirname, join } from "node:path";
import { pipeline } from "node:stream/promises";
import { createGunzip } from "node:zlib";
import { errorMessage, moduleLogger } from "@/logging.ts";
import {
  passesIntegrityCheck,
  removeDatabaseFiles,
  shareWithGroupOf,
  sidecarFiles,
} from "./sqlite.ts";

const log = moduleLogger("restore");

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
  // Where the backup is unpacked and checked: a directory that the app cannot reach, on the same
  // volume as the database.
  stagingDir: string;
  // Every process that has the database open must stop before the file is replaced.
  stopReleases(): Promise<void>;
  // Runs when nothing writes to the database any more, right before it is replaced.
  keepCurrent(): Promise<void>;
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

// The backup is unpacked and checked before anything is stopped, so a broken backup never costs
// the current data.
export async function restoreDatabase(options: RestoreOptions): Promise<void> {
  const suffix = randomBytes(6).toString("hex");
  const staged = join(options.stagingDir, `restore-${suffix}.db`);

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
    // Set here, because in the app's directory the name could lead to another file by then.
    await shareWithGroupOf(dirname(options.database), staged);

    await replace(options, staged);
  } finally {
    await removeDatabaseFiles(staged);
  }
}

async function replace(options: RestoreOptions, staged: string): Promise<void> {
  try {
    await options.stopReleases();
    await options.keepCurrent();
    // The old write-ahead log goes first: SQLite would replay it into the restored file.
    for (const file of sidecarFiles(options.database)) await rm(file, { force: true });
    await rename(staged, options.database);
  } catch (error) {
    // The caller gets the error that came first. It is the one that explains the failed restore.
    await options.startRelease().catch((startError: unknown) => {
      log.error("The release could not be started after a failed restore: {message}", {
        message: errorMessage(startError),
      });
    });
    throw error;
  }
  await options.startRelease();
}
