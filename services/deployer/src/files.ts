import { randomBytes } from "node:crypto";
import { constants, createWriteStream } from "node:fs";
import { chmod, chown, type FileHandle, open, readFile, rename, rm } from "node:fs/promises";
import { pipeline } from "node:stream/promises";

function temporaryName(path: string): string {
  const suffix = randomBytes(6).toString("hex");
  return `${path}.${suffix}.tmp`;
}

export type FileAccess = { mode: number; gid?: number | undefined };

// The temporary file is in the same directory so the rename is atomic. Its content reaches the disk
// before the rename: otherwise a power cut could leave an empty file under the final name.
export async function writeFileAtomic(
  path: string,
  content: string,
  access: FileAccess,
): Promise<void> {
  const temporary = temporaryName(path);
  try {
    const handle = await open(temporary, "wx", 0o600);
    try {
      await handle.writeFile(content);
      if (access.gid !== undefined) await chown(temporary, -1, access.gid);
      await chmod(temporary, access.mode);
      await handle.sync();
    } finally {
      await handle.close();
    }
    await rename(temporary, path);
  } catch (error) {
    await rm(temporary, { force: true });
    throw error;
  }
}

export async function readFileIfExists(path: string): Promise<string | null> {
  try {
    return await readFile(path, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
}

export class UntrustedFileError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "UntrustedFileError";
  }
}

// Opens a file that the agent or the app produced. A symlink or a hard link could point at a file that only
// the deployer can read, so both are refused.
export async function openUntrustedFile(path: string, maxBytes: number): Promise<FileHandle> {
  let handle: FileHandle;
  try {
    // Without O_NONBLOCK, opening a named pipe would wait for a writer forever.
    const flags = constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK;
    handle = await open(path, flags);
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    throw new UntrustedFileError(`Cannot open ${path} (${code ?? "unknown error"}).`);
  }

  const info = await handle.stat();
  const acceptable = info.isFile() && info.nlink === 1 && info.size <= maxBytes;
  if (!acceptable) {
    await handle.close();
    throw new UntrustedFileError(
      `${path} must be a regular file with one link and at most ${maxBytes} bytes.`,
    );
  }
  return handle;
}

export async function copyUntrustedFile(
  source: string,
  target: string,
  maxBytes: number,
): Promise<void> {
  const handle = await openUntrustedFile(source, maxBytes);
  const input = handle.createReadStream({ end: maxBytes });
  const output = createWriteStream(target, { mode: 0o600 });
  await pipeline(input, output);
}

export function parseGroupFile(text: string): Map<string, number> {
  const groups = new Map<string, number>();
  for (const line of text.split("\n")) {
    const [name, , gid] = line.split(":");
    if (name === undefined || gid === undefined || !/^[0-9]+$/.test(gid)) continue;
    groups.set(name, Number(gid));
  }
  return groups;
}

export async function lookupGroupId(name: string): Promise<number> {
  const text = await readFile("/etc/group", "utf8");
  const gid = parseGroupFile(text).get(name);
  if (gid === undefined) throw new Error(`Unix group '${name}' does not exist in /etc/group.`);
  return gid;
}
