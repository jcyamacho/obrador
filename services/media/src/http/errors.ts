import type { Context } from "hono";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import { MAX_AVIF_PIXELS, MAX_PIXELS } from "@/images/process.ts";
import { MB } from "@/limits.ts";

/**
 * The codes of the refusals. Websites choose the text that they show for a failed upload by the code,
 * so after a code is renamed, a website made before shows only its general text.
 */
export type ErrorKind =
  | "bad_request"
  | "unknown_host"
  | "cross_origin"
  | "unauthenticated"
  | "password_change_required"
  | "forbidden"
  | "not_found"
  | "too_large"
  | "too_many_pixels"
  | "unsupported_type"
  | "undecodable"
  | "quota_exceeded"
  | "busy"
  | "disk_full";

const STATUS: Record<ErrorKind, ContentfulStatusCode> = {
  bad_request: 400,
  unauthenticated: 401,
  cross_origin: 403,
  password_change_required: 403,
  forbidden: 403,
  not_found: 404,
  // Traefik routes only the configured hosts here; another host means a misrouted request.
  unknown_host: 421,
  too_large: 413,
  too_many_pixels: 413,
  unsupported_type: 415,
  undecodable: 422,
  quota_exceeded: 507,
  busy: 503,
  // Not 507, which tells the user to delete images: that would not help here.
  disk_full: 503,
};

const MESSAGES: Record<ErrorKind, string> = {
  bad_request: "Send the image as a multipart form with one field named file.",
  unknown_host: "This host does not serve images.",
  cross_origin: "The request did not come from this site.",
  unauthenticated: "Sign in to upload or manage images.",
  password_change_required: "Change your password before uploading images.",
  forbidden: "Only the owner of this image or an admin can do that.",
  not_found: "Image not found.",
  too_large: "The file is too large.",
  too_many_pixels: `The image has too many pixels. The limit is ${MAX_PIXELS / 1_000_000} megapixels, or ${MAX_AVIF_PIXELS / 1_000_000} for AVIF.`,
  unsupported_type: "Only JPEG, PNG, WebP, GIF and AVIF images are supported.",
  undecodable: "The image could not be read. It may be damaged.",
  quota_exceeded: "Your image storage is full. Delete some images to upload more.",
  busy: "Too many images are being processed. Try again in a moment.",
  disk_full: "This site has no space left for images. Tell its administrator.",
};

export function errorResponse(c: Context, kind: ErrorKind) {
  return c.json({ error: kind, message: MESSAGES[kind] }, STATUS[kind]);
}

/**
 * The 413 of an upload. It names the limit and carries it as `maxFileBytes`, so a page can
 * tell the user what fits.
 */
export function tooLargeResponse(c: Context, maxFileBytes: number) {
  const body = {
    error: "too_large",
    message: `The file is larger than ${maxFileBytes / MB} MB.`,
    maxFileBytes,
  };
  return c.json(body, STATUS.too_large);
}
