import { statfs } from "node:fs/promises";
import { MB } from "@/limits.ts";

const RESERVED_SHARE = 0.1;
const MAX_RESERVED_BYTES = 2048 * MB;

/**
 * Whether the volume can take uploads. The databases, the releases and the backups share it, and
 * all of them fail when it is full, so uploads stop while a part of it is still free.
 */
export function hasRoomForUploads(totalBytes: number, availableBytes: number): boolean {
  const reserved = Math.min(totalBytes * RESERVED_SHARE, MAX_RESERVED_BYTES);
  return availableBytes > reserved;
}

export async function volumeHasRoom(directory: string): Promise<boolean> {
  const volume = await statfs(directory);
  return hasRoomForUploads(volume.blocks * volume.bsize, volume.bavail * volume.bsize);
}
