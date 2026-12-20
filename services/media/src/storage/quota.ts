import type { Limits } from "@/limits.ts";

export function quotaFor(limits: Limits, isAdmin: boolean): number {
  return isAdmin ? limits.adminQuotaBytes : limits.userQuotaBytes;
}

/** True when storing `incoming` more bytes keeps the user within the quota. */
export function fitsQuota(usedBytes: number, incomingBytes: number, quotaBytes: number): boolean {
  return usedBytes + incomingBytes <= quotaBytes;
}
