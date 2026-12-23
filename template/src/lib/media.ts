import { z } from "zod";

// Images live in the media service, which the appliance runs under /_media on this origin. The
// app never receives or stores a file: the browser uploads to the service, the service answers
// with an id, and a table of the app stores that id. This file is the browser's side of it.

export const imageVariants = ["sm", "md", "lg"] as const;
export type ImageVariant = (typeof imageVariants)[number] | "original";

/** The widest each variant can be, in pixels. A smaller upload is never enlarged. */
const variantMaxWidth = { sm: 320, md: 800, lg: 1600 } as const;

const megabyte = 1024 * 1024;

/** What the file picker offers. The service decides the real type from the file's bytes. */
export const acceptedImageTypes = "image/jpeg,image/png,image/webp,image/gif,image/avif";

/** An id as the service issues it. Check every id that comes from a request with this. */
export const imageIdSchema = z.string().regex(/^[A-Za-z0-9_-]{16,128}$/, "Not an image id.");

export function imageUrl(id: string, variant: ImageVariant): string {
  return `/_media/${encodeURIComponent(id)}/${variant}`;
}

/** The `srcset` of an image: its three sizes with the width the browser may assume for each. */
export function imageSrcSet(id: string): string {
  return imageVariants
    .map((variant) => `${imageUrl(id, variant)} ${variantMaxWidth[variant]}w`)
    .join(", ");
}

export type UploadProblemKind =
  | "too-large"
  | "unsupported-type"
  | "unreadable"
  | "quota"
  | "signed-out"
  | "not-allowed"
  | "failed";

export interface UploadProblem {
  kind: UploadProblemKind;
  /** A sentence for the person who picked the file. */
  message: string;
}

const problems: Record<UploadProblemKind, string> = {
  "too-large": "This file is too large. Choose a smaller image.",
  "unsupported-type": "This file is not a JPEG, PNG, WebP, GIF or AVIF image.",
  unreadable: "This image is damaged or too large in pixels to open. Try another one.",
  quota: "Your image storage is full. Remove images you no longer use, then try again.",
  "signed-out": "You are signed out. Sign in again, then upload the image.",
  "not-allowed": "You cannot upload images right now.",
  failed: "The upload did not go through. Try again.",
};

const problemByStatus: Record<number, UploadProblemKind> = {
  401: "signed-out",
  403: "not-allowed",
  409: "quota",
  413: "too-large",
  415: "unsupported-type",
  422: "unreadable",
  507: "quota",
};

/** The problem behind a status of the upload API, in words a user can act on. */
export function uploadProblem(status: number): UploadProblem {
  const kind = problemByStatus[status] ?? "failed";
  return { kind, message: problems[kind] };
}

/** A size limit in the unit the installation sets it in, for texts like "up to 20 MB". */
export function formatMegabytes(bytes: number): string {
  return `${Math.floor(bytes / megabyte)} MB`;
}

function tooLargeProblem(maxFileBytes: number | null): UploadProblem {
  if (maxFileBytes === null) {
    return uploadProblem(413);
  }

  const limit = formatMegabytes(maxFileBytes);
  return {
    kind: "too-large",
    message: `This file is larger than ${limit}. Choose a smaller image.`,
  };
}

const limitsSchema = z.object({ maxFileBytes: z.number().int().positive() });

let maxFileBytesRequest: Promise<number | null> | undefined;

async function requestMaxFileBytes(): Promise<number | null> {
  try {
    const response = await fetch("/_media/api/limits");

    if (!response.ok) {
      return null;
    }

    const limits = limitsSchema.safeParse(await response.json());
    return limits.success ? limits.data.maxFileBytes : null;
  } catch {
    return null;
  }
}

/**
 * The largest file the media service accepts, as the installation configured it. Asked once
 * per page load. Null when the service did not answer; the upload then finds out by itself.
 */
export function fetchMaxFileBytes(): Promise<number | null> {
  maxFileBytesRequest ??= requestMaxFileBytes();
  return maxFileBytesRequest;
}

const tooManyPixelsSchema = z.object({ error: z.literal("too_many_pixels") });

// The service answers 413 both for a file over the size limit and for an image with too many
// pixels. The body says which.
async function readTooLarge(response: Response): Promise<UploadProblem> {
  const body = await response.json().catch(() => null);

  if (tooManyPixelsSchema.safeParse(body).success) {
    return uploadProblem(422);
  }

  const limits = limitsSchema.safeParse(body);
  return tooLargeProblem(limits.success ? limits.data.maxFileBytes : null);
}

const uploadedImageSchema = z.object({ id: imageIdSchema });

export type UploadResult = { ok: true; imageId: string } | { ok: false; problem: UploadProblem };

/** Sends one file to the media service. It never throws: a failure is a result with a problem. */
export async function uploadImage(file: File): Promise<UploadResult> {
  const maxFileBytes = await fetchMaxFileBytes();

  if (maxFileBytes !== null && file.size > maxFileBytes) {
    return { ok: false, problem: tooLargeProblem(maxFileBytes) };
  }

  const body = new FormData();
  body.set("file", file);

  try {
    const response = await fetch("/_media/api/images", { method: "POST", body });

    if (response.status === 413) {
      return { ok: false, problem: await readTooLarge(response) };
    }

    if (!response.ok) {
      return { ok: false, problem: uploadProblem(response.status) };
    }

    const uploaded = uploadedImageSchema.parse(await response.json());
    return { ok: true, imageId: uploaded.id };
  } catch {
    return { ok: false, problem: uploadProblem(0) };
  }
}

/**
 * Asks the media service to delete an image the user owns. Call it after the app stopped
 * using the id, so that images nobody shows do not fill the user's storage. Returns whether
 * the image is gone, which is also true when it was deleted before.
 */
export async function deleteImage(id: string): Promise<boolean> {
  try {
    const url = `/_media/api/images/${encodeURIComponent(id)}`;
    const response = await fetch(url, { method: "DELETE" });

    return response.ok || response.status === 404;
  } catch {
    return false;
  }
}
