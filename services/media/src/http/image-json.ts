import { CONTENT_TYPES, type ImageType } from "@/images/format.ts";
import { type Variant, VARIANTS } from "@/images/variants.ts";
import type { ImageRow } from "@/storage/db/schema.ts";

export const MEDIA_PREFIX = "/_media";

export type ImageJson = {
  id: string;
  /** MIME type of the original. Variants are always `image/webp`. */
  type: string;
  width: number;
  height: number;
  /** Bytes stored for the original and its variants; what counts against the quota. */
  bytes: number;
  created: string;
  ownerId: string;
  urls: Record<Variant, string>;
};

export function imageUrl(id: string, variant: Variant): string {
  return `${MEDIA_PREFIX}/${id}/${variant}`;
}

export function imageJson(row: ImageRow & { type: ImageType }): ImageJson {
  return {
    id: row.id,
    type: CONTENT_TYPES[row.type],
    width: row.width,
    height: row.height,
    bytes: row.bytes,
    created: row.created.toISOString(),
    ownerId: row.ownerId,
    urls: Object.fromEntries(
      VARIANTS.map((variant) => [variant, imageUrl(row.id, variant)]),
    ) as Record<Variant, string>,
  };
}
