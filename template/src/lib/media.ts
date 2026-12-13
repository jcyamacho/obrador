import { z } from "zod";

// Images live in the media service, which the appliance runs under /_media on this origin. The
// app never receives or stores a file: the browser uploads to the service, the service answers
// with an id, and a table of the app stores that id. This file is the browser's side of it.

export const imageVariants = ["sm", "md", "lg"] as const;
export type ImageVariant = (typeof imageVariants)[number] | "original";

/** The widest each variant can be, in pixels. A smaller upload is never enlarged. */
const variantMaxWidth = { sm: 320, md: 800, lg: 1600 } as const;

/** The largest file the service accepts. Checked here too, to answer before the upload. */
export const maxUploadBytes = 20 * 1024 * 1024;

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
  "too-large": "This file is larger than 20 MB. Choose a smaller image.",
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

const uploadedImageSchema = z.object({ id: imageIdSchema });

export type UploadResult = { ok: true; imageId: string } | { ok: false; problem: UploadProblem };

/** Sends one file to the media service. It never throws: a failure is a result with a problem. */
export async function uploadImage(file: File): Promise<UploadResult> {
  if (file.size > maxUploadBytes) {
    return { ok: false, problem: uploadProblem(413) };
  }

  const body = new FormData();
  body.set("file", file);

  try {
    const response = await fetch("/_media/api/images", { method: "POST", body });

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
 * the service accepted it.
 */
export async function deleteImage(id: string): Promise<boolean> {
  try {
    const url = `/_media/api/images/${encodeURIComponent(id)}`;
    const response = await fetch(url, { method: "DELETE" });

    return response.ok;
  } catch {
    return false;
  }
}
