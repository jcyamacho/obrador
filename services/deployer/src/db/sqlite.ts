import { Database } from "bun:sqlite";
import { chmod, chown, mkdir, open, rm, stat } from "node:fs/promises";
import { dirname } from "node:path";

export const BUSY_TIMEOUT_MS = 5000;

export function fileUrl(path: string): string {
  return `file:${path}`;
}

export function writeAheadLog(database: string): string {
  return `${database}-wal`;
}

// The files SQLite keeps next to a database in WAL mode.
export function sidecarFiles(database: string): string[] {
  return [writeAheadLog(database), `${database}-shm`];
}

// Several processes share each database file, so every connection waits on locks, uses the
// write-ahead log and enforces foreign keys. The timeout comes first: switching the journal
// mode needs a lock that another process may hold.
export function openDatabase(path: string): Database {
  const database = new Database(path, { readwrite: true, create: true });
  try {
    database.run(`PRAGMA busy_timeout = ${BUSY_TIMEOUT_MS}`);
    database.run("PRAGMA journal_mode = WAL");
    database.run("PRAGMA foreign_keys = ON");
  } catch (error) {
    database.close();
    throw error;
  }
  return database;
}

// The deployer opens a database for one operation and closes it again: it must not hold the
// production file open while a restore replaces it. Statements are synchronous and block the
// event loop while they run.
export function withDatabase<T>(path: string, use: (database: Database) => T): T {
  const database = openDatabase(path);
  try {
    return use(database);
  } finally {
    database.close();
  }
}

// True when the file is a SQLite database that passes `PRAGMA integrity_check`. An empty file
// would pass as a database with no tables, so it is refused.
export async function passesIntegrityCheck(path: string): Promise<boolean> {
  const info = await stat(path);
  if (info.size === 0) return false;

  let database: Database | undefined;
  try {
    database = new Database(path, { readwrite: true, create: false });
    const rows = database.query("PRAGMA integrity_check").values();
    return rows.length === 1 && rows[0]?.[0] === "ok";
  } catch {
    return false;
  } finally {
    database?.close();
  }
}

// `VACUUM INTO` writes a consistent copy while other connections keep using the database.
export function snapshotDatabase(database: string, target: string): void {
  withDatabase(database, (connection) => connection.query("VACUUM INTO ?").run(target));
}

// Gives a file the group and mode of a database in `directoryPath`. The production directory is
// setgid, so a file created there has its group already.
export async function shareWithGroupOf(directoryPath: string, path: string): Promise<void> {
  const directory = await stat(directoryPath);
  const file = await stat(path);
  if (file.gid !== directory.gid) await chown(path, -1, directory.gid);
  // Only the owner of a file can set its mode, and this also runs as another user.
  if ((file.mode & 0o777) !== 0o660) await chmod(path, 0o660);
}

// Creates the production database before a release can. The empty file gets its group and mode
// first, because SQLite copies the mode of the main file to the -wal and -shm files it creates.
export async function ensureDatabaseFile(path: string): Promise<void> {
  const handle = await open(path, "a", 0o660);
  await handle.close();
  await shareWithGroupOf(dirname(path), path);
  withDatabase(path, () => undefined);
}

export async function ensureDirectories(directories: readonly string[]): Promise<void> {
  for (const directory of directories) await mkdir(directory, { recursive: true });
}

export async function removeDatabaseFiles(path: string): Promise<void> {
  for (const file of [path, ...sidecarFiles(path)]) await rm(file, { force: true });
}
