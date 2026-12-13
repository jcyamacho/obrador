import type { Variant } from "./ids.ts";
import { CONTENT_TYPES, type ImageType } from "./image-type.ts";

/**
 * Headers of a stored file. The type comes from the stored record, never from
 * the request. The CSP sandbox and `nosniff` keep a file that a browser would
 * read as a document from running anything on the site's origin.
 */
export function fileHeaders(type: ImageType, variant: Variant, etag: string): Headers {
  return new Headers({
    "content-type": variant === "original" ? CONTENT_TYPES[type] : "image/webp",
    "cache-control": "public, max-age=31536000, immutable",
    "x-content-type-options": "nosniff",
    "content-security-policy": "default-src 'none'; sandbox",
    "cross-origin-resource-policy": "same-site",
    etag,
  });
}

/** Files never change once written, so the id and variant identify the bytes. */
export function fileEtag(id: string, variant: Variant): string {
  return `"${id}.${variant}"`;
}

/** `If-None-Match` matching with the weak comparison that RFC 9110 prescribes for it. */
export function matchesEtag(ifNoneMatch: string | null, etag: string): boolean {
  if (ifNoneMatch === null) {
    return false;
  }
  const candidates = ifNoneMatch.split(",").map((value) => value.trim().replace(/^W\//, ""));
  return candidates.some((candidate) => candidate === "*" || candidate === etag);
}
