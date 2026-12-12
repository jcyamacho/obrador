import {
  chmod,
  copyFile,
  cp,
  lstat,
  mkdir,
  open,
  readdir,
  rename,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { dirname, join } from "node:path";
import { openUntrustedFile } from "../files.ts";
import { type ByteReader, readTarEntries, type TarEntry } from "./tar.ts";

const MAX_ARCHIVE_BYTES = 4 * 1024 ** 3;
const COPY_CHUNK = 1024 * 1024;
const RELEASE_ROOTS = [".output", "drizzle"];

export class PackageError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PackageError";
  }
}

function ancestors(path: string): string[] {
  const segments = path.split("/");
  return segments.slice(1).map((_, index) => segments.slice(0, index + 1).join("/"));
}

// Everything the release may contain, checked before anything is written. Pure.
export function validateReleaseEntries(entries: readonly TarEntry[]): void {
  const linkPaths = new Set(
    entries.filter((entry) => entry.type === "symlink").map((entry) => entry.path),
  );

  for (const entry of entries) {
    const root = entry.path.split("/")[0] as string;
    if (!RELEASE_ROOTS.includes(root)) {
      throw new PackageError(
        `Unexpected entry '${entry.path}': a release holds .output and drizzle.`,
      );
    }

    const isLink = entry.type === "symlink" || entry.type === "hardlink";
    if (root === "drizzle" && isLink) {
      throw new PackageError(`'${entry.path}' is a link. Links are not allowed under drizzle/.`);
    }
    if (RELEASE_ROOTS.includes(entry.path) && entry.type !== "directory") {
      throw new PackageError(`'${entry.path}' must be a directory.`);
    }
    // Nothing may be written through a link, which could point outside the release.
    if (ancestors(entry.path).some((ancestor) => linkPaths.has(ancestor))) {
      throw new PackageError(`'${entry.path}' is inside a symbolic link.`);
    }
  }
}

async function writeEntryFile(
  read: ByteReader,
  entry: Extract<TarEntry, { type: "file" }>,
  target: string,
): Promise<void> {
  // Fixed modes: a setuid bit from the build must never land on a file the deployer owns.
  const handle = await open(target, "wx", entry.executable ? 0o755 : 0o644);
  try {
    for (let done = 0; done < entry.size; done += COPY_CHUNK) {
      const length = Math.min(COPY_CHUNK, entry.size - done);
      const chunk = await read(entry.offset + done, length);
      if (chunk.length !== length) throw new PackageError("The build archive is truncated.");
      await handle.write(chunk);
    }
  } finally {
    await handle.close();
  }
}

async function extractEntries(
  read: ByteReader,
  entries: readonly TarEntry[],
  staging: string,
): Promise<void> {
  const files = new Set<string>();

  for (const entry of entries) {
    const target = join(staging, entry.path);
    if (entry.type === "directory") {
      await mkdir(target, { recursive: true, mode: 0o755 });
    } else if (entry.type === "file") {
      await mkdir(dirname(target), { recursive: true, mode: 0o755 });
      await writeEntryFile(read, entry, target);
      files.add(entry.path);
    } else if (entry.type === "hardlink") {
      const source = entry.target.replace(/^\.\//, "");
      if (!files.has(source))
        throw new PackageError(`'${entry.path}' links to a file outside the build.`);
      await mkdir(dirname(target), { recursive: true, mode: 0o755 });
      await copyFile(join(staging, source), target);
    }
  }

  // Links come last and are stored as written, never followed.
  for (const entry of entries) {
    if (entry.type !== "symlink") continue;
    const target = join(staging, entry.path);
    await mkdir(dirname(target), { recursive: true, mode: 0o755 });
    await symlink(entry.target, target);
  }
}

// Modes are set here, not taken from the build or the umask: a release must be readable by
// user `app` and must carry no setuid or group-writable file.
async function openPermissions(directory: string): Promise<void> {
  await chmod(directory, 0o755);
  const entries = await readdir(directory, { withFileTypes: true });

  for (const entry of entries) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) {
      await openPermissions(path);
    } else if (entry.isFile()) {
      const info = await lstat(path);
      await chmod(path, (info.mode & 0o100) === 0 ? 0o644 : 0o755);
    }
  }
}

async function requireFile(path: string, label: string): Promise<void> {
  const info = await lstat(path).catch(() => null);
  if (info === null || !info.isFile()) throw new PackageError(`The build has no ${label}.`);
}

export type ReleaseManifest = { id: string; createdAt: string };

async function finishRelease(
  staging: string,
  final: string,
  manifest: ReleaseManifest,
): Promise<void> {
  await requireFile(join(staging, ".output", "server", "index.mjs"), ".output/server/index.mjs");
  await requireFile(
    join(staging, "drizzle", "meta", "_journal.json"),
    "drizzle/meta/_journal.json",
  );

  const text = `${JSON.stringify(manifest, null, 2)}\n`;
  await writeFile(join(staging, "release.json"), text);
  await openPermissions(join(staging, ".output"));
  await openPermissions(join(staging, "drizzle"));
  await chmod(join(staging, "release.json"), 0o644);
  await rm(final, { recursive: true, force: true });
  await rename(staging, final);
  // The staging directory stayed private until every mode inside it was set.
  await chmod(final, 0o755);
}

async function freshStaging(releasesDir: string, id: string): Promise<string> {
  const staging = join(releasesDir, `.staging-${id}`);
  await rm(staging, { recursive: true, force: true });
  await mkdir(staging, { recursive: true, mode: 0o700 });
  return staging;
}

export type PackageInput = {
  // Archive of `.output` and `drizzle`, written by user `agent`.
  archive: string;
  releasesDir: string;
  manifest: ReleaseManifest;
};

// The deployer never reads the build directory itself: the agent could swap a path for a link
// to a secret between the check and the read. The agent's own tar reads the tree, and the
// deployer only unpacks bytes.
export async function packageRelease(input: PackageInput): Promise<void> {
  const staging = await freshStaging(input.releasesDir, input.manifest.id);
  const handle = await openUntrustedFile(input.archive, MAX_ARCHIVE_BYTES);

  try {
    const info = await handle.stat();
    const read: ByteReader = async (position, length) => {
      const buffer = Buffer.alloc(length);
      const result = await handle.read(buffer, 0, length, position);
      return buffer.subarray(0, result.bytesRead);
    };

    const entries = await readTarEntries(read, info.size);
    validateReleaseEntries(entries);
    await extractEntries(read, entries, staging);
    await finishRelease(staging, join(input.releasesDir, input.manifest.id), input.manifest);
  } catch (error) {
    await rm(staging, { recursive: true, force: true });
    throw error;
  } finally {
    await handle.close();
  }
}

// The seed release ships in the image, owned by root, so it is copied as it is.
export async function installSeedRelease(
  seedDir: string,
  releasesDir: string,
  manifest: ReleaseManifest,
): Promise<void> {
  const staging = await freshStaging(releasesDir, manifest.id);
  await cp(join(seedDir, ".output"), join(staging, ".output"), {
    recursive: true,
    verbatimSymlinks: true,
  });
  await cp(join(seedDir, "drizzle"), join(staging, "drizzle"), {
    recursive: true,
    verbatimSymlinks: true,
  });
  await finishRelease(staging, join(releasesDir, manifest.id), manifest);
}
