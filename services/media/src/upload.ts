import { declaresTooLarge, readCappedBody } from "./body.ts";
import type { ErrorKind } from "./errors.ts";
import { MediaError } from "./errors.ts";
import { RESIZED_VARIANTS } from "./ids.ts";
import { detectImageType } from "./image-type.ts";
import { uploadBodyCap } from "./limits.ts";
import { processImage, type ProcessedImage } from "./image.ts";
import { variantFileName } from "./files.ts";

export type UploadOutcome = { kind: "ok"; image: ProcessedImage } | { kind: ErrorKind };

/**
 * Reads the multipart body up to the cap and turns its `file` field into a
 * re-encoded image. The type comes from the bytes only; the part's file name
 * and content type are ignored.
 */
export async function readUpload(request: Request, maxFileBytes: number): Promise<UploadOutcome> {
  const bodyCap = uploadBodyCap(maxFileBytes);
  const contentType = request.headers.get("content-type") ?? "";
  if (!contentType.toLowerCase().startsWith("multipart/form-data")) {
    return { kind: "bad_request" };
  }
  if (declaresTooLarge(request.headers, bodyCap)) {
    return { kind: "too_large" };
  }

  const body = await readCappedBody(request.body, bodyCap);
  if (body.kind === "too_large") {
    return { kind: "too_large" };
  }

  const form = await new Response(body.bytes, { headers: { "content-type": contentType } })
    .formData()
    .catch(() => null);
  const file = form?.get("file");
  if (!(file instanceof Blob)) {
    return { kind: "bad_request" };
  }
  if (file.size > maxFileBytes) {
    return { kind: "too_large" };
  }

  const bytes = new Uint8Array(await file.arrayBuffer());
  const type = detectImageType(bytes);
  if (type === null) {
    return { kind: "unsupported_type" };
  }

  try {
    const image = await processImage(bytes, type);
    return { kind: "ok", image };
  } catch (error) {
    if (error instanceof MediaError) {
      return { kind: error.kind };
    }
    throw error;
  }
}

/** File names and contents of an image as they are stored. */
export function storedFiles(image: ProcessedImage): Map<string, Uint8Array> {
  return new Map([
    [variantFileName("original", image.type), image.original],
    ...RESIZED_VARIANTS.map(
      (variant) => [variantFileName(variant, image.type), image.variants[variant]] as const,
    ),
  ]);
}

export function storedBytes(files: ReadonlyMap<string, Uint8Array>): number {
  return [...files.values()].reduce((total, bytes) => total + bytes.byteLength, 0);
}
