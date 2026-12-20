import { removeImageFiles, removeStaleIncoming } from "./files.ts";
import type { ImageIndex } from "./image-index.ts";

/** How long a deleted image keeps its files before the purge removes them. */
const DELETED_RETENTION_DAYS = 30;

const DAY_MS = 24 * 60 * 60 * 1000;

/** An upload takes seconds; staging left for longer than this belongs to a crashed one. */
const STALE_INCOMING_MS = 60 * 60 * 1000;

/** Images deleted before this moment have passed their retention and lose their files. */
export function purgeCutoff(now: Date): Date {
  return new Date(now.getTime() - DELETED_RETENTION_DAYS * DAY_MS);
}

/**
 * Removes for good the images of one store that were deleted more than the
 * retention period ago: files first, then the row, so a failure leaves a row
 * that the next run retries. Returns how many images were removed.
 */
export async function purgeStore(root: string, index: ImageIndex, now: Date): Promise<number> {
  const expired = index.deletedBefore(purgeCutoff(now));
  for (const id of expired) {
    await removeImageFiles(root, id);
    index.remove(id);
  }
  await removeStaleIncoming(root, new Date(now.getTime() - STALE_INCOMING_MS));
  return expired.length;
}
