import { z } from "zod";
import { messageFor } from "@/i18n/message-for";
import { texts } from "@/i18n/texts";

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

/** A size limit in the unit the installation sets it in, for texts like "up to 20 MB". */
export function formatMegabytes(bytes: number): string {
  return `${Math.floor(bytes / megabyte)} MB`;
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

const refusalSchema = z.object({
  error: z.string(),
  maxFileBytes: z.number().int().positive().optional(),
});

/** The service's own `message` is always in English, so this chooses a text by its code. */
async function refusalMessage(response: Response): Promise<string> {
  const t = texts().upload;
  const refusal = refusalSchema.safeParse(await response.json().catch(() => null));

  if (!refusal.success) {
    return t.failed;
  }

  const { error, maxFileBytes } = refusal.data;

  if (error === "too_large" && maxFileBytes !== undefined) {
    return t.largerThan(formatMegabytes(maxFileBytes));
  }

  return messageFor(t.byCode, error) ?? t.failed;
}

const uploadedImageSchema = z.object({ id: imageIdSchema });

export type UploadResult =
  | { ok: true; imageId: string }
  | {
      ok: false;
      /** A sentence for the person who picked the file. */
      problem: string;
    };

/** Sends one file to the media service. It never throws: a failure is a result with a problem. */
export async function uploadImage(file: File): Promise<UploadResult> {
  const maxFileBytes = await fetchMaxFileBytes();

  if (maxFileBytes !== null && file.size > maxFileBytes) {
    return { ok: false, problem: texts().upload.largerThan(formatMegabytes(maxFileBytes)) };
  }

  const body = new FormData();
  body.set("file", file);

  try {
    const response = await fetch("/_media/api/images", { method: "POST", body });

    if (!response.ok) {
      return { ok: false, problem: await refusalMessage(response) };
    }

    const uploaded = uploadedImageSchema.parse(await response.json());
    return { ok: true, imageId: uploaded.id };
  } catch {
    return { ok: false, problem: texts().upload.failed };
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
