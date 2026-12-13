export const MB = 1024 * 1024;

/** The limits an installation can set through the environment. */
export type Limits = {
  /** Largest file a user can upload. */
  maxFileBytes: number;
  /** Stored bytes per user, counting the original and its variants. */
  userQuotaBytes: number;
  adminQuotaBytes: number;
};

export const DEFAULT_LIMITS: Limits = {
  maxFileBytes: 20 * MB,
  userQuotaBytes: 200 * MB,
  adminQuotaBytes: 2048 * MB,
};

/**
 * Room for the multipart boundaries and part headers around the file. The
 * upload body is read up to the file limit plus this, and no further.
 */
const MULTIPART_OVERHEAD_BYTES = 64 * 1024;

export function uploadBodyCap(maxFileBytes: number): number {
  return maxFileBytes + MULTIPART_OVERHEAD_BYTES;
}

/**
 * Largest decoded image, counted over every frame of an animation. Checked
 * from the header before the pixels are decoded, against decompression bombs.
 */
export const MAX_PIXELS = 40_000_000;

/** How long a deleted image keeps its files before the purge removes them. */
export const DELETED_RETENTION_DAYS = 30;

/** Maximum width of each WebP variant. Smaller images are never upscaled. */
export const VARIANT_WIDTHS = { sm: 320, md: 800, lg: 1600 } as const;
