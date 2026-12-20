import { randomBytes } from "node:crypto";
import { mkdir, readdir, rename, rm, rmdir, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { EXTENSIONS, type ImageType } from "@/images/format.ts";
import type { ProcessedImage } from "@/images/process.ts";
import { RESIZED_VARIANTS, type Variant } from "@/images/variants.ts";
import { isImageId } from "./ids.ts";

/**
 * Uploads are assembled here and renamed into place whole. A leading dot cannot
 * start an image id, so this never collides with a shard directory.
 */
const INCOMING_DIR = ".incoming";

/** `<store>/<first 2 chars of id>/<id>`. Refuses anything that is not an image id. */
export function imageDir(storeRoot: string, id: string): string {
  if (!isImageId(id)) {
    throw new Error("Refusing to build a path from an invalid image id");
  }
  return join(storeRoot, id.slice(0, 2), id);
}

export function variantFileName(variant: Variant, type: ImageType): string {
  return variant === "original" ? `original.${EXTENSIONS[type]}` : `${variant}.webp`;
}

/** File names and contents of an image as they are stored. */
export function storedFiles(image: ProcessedImage): Map<string, Uint8Array> {
  return new Map([
    [variantFileName("original", image.type), image.original],
    ...RESIZED_VARIANTS.map(
      (variant) => [variantFileName(variant, image.type), image.variants[variant]] as const,
    ),
  ]);
}

export function storedBytes(files: ReadonlyMap<string, Uint8Array>): number {
  return [...files.values()].reduce((total, bytes) => total + bytes.byteLength, 0);
}

export function variantPath(storeRoot: string, id: string, variant: Variant, type: ImageType) {
  return join(imageDir(storeRoot, id), variantFileName(variant, type));
}

/**
 * Writes the files of one image into a temporary directory of the store, then
 * renames that directory to its final place, so no reader ever sees a
 * half-written file.
 */
export async function writeImageFiles(
  storeRoot: string,
  id: string,
  files: ReadonlyMap<string, Uint8Array>,
): Promise<void> {
  const finalDir = imageDir(storeRoot, id);
  const staging = join(storeRoot, INCOMING_DIR, `${id}-${randomBytes(6).toString("hex")}`);
  await mkdir(staging, { recursive: true, mode: 0o700 });
  try {
    for (const [name, bytes] of files) {
      await writeFile(join(staging, name), bytes, { mode: 0o600 });
    }
    await mkdir(join(storeRoot, id.slice(0, 2)), { recursive: true, mode: 0o700 });
    await rename(staging, finalDir);
  } catch (error) {
    await rm(staging, { recursive: true, force: true });
    throw error;
  }
}

export async function removeImageFiles(storeRoot: string, id: string): Promise<void> {
  const dir = imageDir(storeRoot, id);
  await rm(dir, { recursive: true, force: true });
  // The shard directory goes once empty; another image may still be in it.
  await rmdir(join(storeRoot, id.slice(0, 2))).catch(() => undefined);
}

/** Removes staging directories left by an upload that crashed before its rename. */
export async function removeStaleIncoming(storeRoot: string, olderThan: Date): Promise<number> {
  const incoming = join(storeRoot, INCOMING_DIR);
  const names = await readdir(incoming).catch(() => []);
  let removed = 0;
  for (const name of names) {
    const path = join(incoming, name);
    const info = await stat(path).catch(() => null);
    if (info !== null && info.mtime < olderThan) {
      await rm(path, { recursive: true, force: true });
      removed += 1;
    }
  }
  return removed;
}
