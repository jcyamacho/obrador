import { randomBytes } from "node:crypto";
import { readlink, rename, rm, symlink } from "node:fs/promises";
import { basename, join } from "node:path";
import type { Paths } from "../config.ts";
import { isReleaseId } from "../release-id.ts";
import { note, type Run } from "./context.ts";

// Replaces the link in one rename, so /data/current always points at a release.
export async function pointCurrent(paths: Paths, id: string): Promise<void> {
  const suffix = randomBytes(6).toString("hex");
  const temporary = `${paths.current}.${suffix}.tmp`;
  try {
    await symlink(join("releases", id), temporary);
    await rename(temporary, paths.current);
  } catch (error) {
    await rm(temporary, { force: true });
    throw error;
  }
}

export async function readCurrent(paths: Paths): Promise<string | null> {
  try {
    const target = await readlink(paths.current);
    const id = basename(target);
    return isReleaseId(id) ? id : null;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
}

export async function switchTraffic(run: Run, port: number): Promise<void> {
  await run.deps.proxy.apply(port);
  await pointCurrent(run.deps.paths, run.id);
  note(run, "switch", `Traffic now goes to release ${run.id} on port ${port}.`);
}

// Puts the link back after a failed switch.
export async function restoreCurrent(paths: Paths, previousId: string | undefined): Promise<void> {
  if (previousId === undefined) {
    await rm(paths.current, { force: true });
    return;
  }
  await pointCurrent(paths, previousId);
}
