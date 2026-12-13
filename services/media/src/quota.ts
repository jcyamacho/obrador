import { ADMIN_QUOTA_BYTES, USER_QUOTA_BYTES } from "./limits.ts";

export function quotaFor(isAdmin: boolean): number {
  return isAdmin ? ADMIN_QUOTA_BYTES : USER_QUOTA_BYTES;
}

/** True when storing `incoming` more bytes keeps the user within the quota. */
export function fitsQuota(usedBytes: number, incomingBytes: number, quotaBytes: number): boolean {
  return usedBytes + incomingBytes <= quotaBytes;
}
