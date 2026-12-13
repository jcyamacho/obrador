import { MAX_PIXELS, MB } from "./limits.ts";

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
  | "quota_exceeded";

const STATUS: Record<ErrorKind, number> = {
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
  too_many_pixels: `The image is larger than ${MAX_PIXELS / 1_000_000} megapixels.`,
  unsupported_type: "Only JPEG, PNG, WebP, GIF and AVIF images are supported.",
  undecodable: "The image could not be read. It may be damaged.",
  quota_exceeded: "Your image storage is full. Delete some images to upload more.",
};

export type ErrorBody = { error: ErrorKind; message: string };

export function errorStatus(kind: ErrorKind): number {
  return STATUS[kind];
}

export function errorBody(kind: ErrorKind): ErrorBody {
  return { error: kind, message: MESSAGES[kind] };
}

export function errorResponse(kind: ErrorKind): Response {
  return Response.json(errorBody(kind), {
    status: errorStatus(kind),
    headers: { "cache-control": "no-store" },
  });
}

/**
 * The 413 of an upload. It names the limit and carries it as `maxFileBytes`, so a page can
 * tell the user what fits.
 */
export function tooLargeResponse(maxFileBytes: number): Response {
  const body = {
    error: "too_large",
    message: `The file is larger than ${maxFileBytes / MB} MB.`,
    maxFileBytes,
  };
  return Response.json(body, {
    status: errorStatus("too_large"),
    headers: { "cache-control": "no-store" },
  });
}

/** An expected refusal raised from deep in an upload, carried to the handler. */
export class MediaError extends Error {
  readonly kind: ErrorKind;

  constructor(kind: ErrorKind) {
    super(MESSAGES[kind]);
    this.kind = kind;
  }
}
