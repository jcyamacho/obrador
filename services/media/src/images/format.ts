export type ImageType = "jpeg" | "png" | "webp" | "gif" | "avif";

export const IMAGE_TYPES: readonly ImageType[] = ["jpeg", "png", "webp", "gif", "avif"];

export const CONTENT_TYPES: Record<ImageType, string> = {
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  gif: "image/gif",
  avif: "image/avif",
};

export const EXTENSIONS: Record<ImageType, string> = {
  jpeg: "jpg",
  png: "png",
  webp: "webp",
  gif: "gif",
  avif: "avif",
};

const AVIF_BRANDS = new Set(["avif", "avis"]);

/**
 * How much of an `ftyp` box is searched for a brand. The box states its own length, which an
 * upload can set to the whole file. Real files name fewer than ten brands.
 */
const FTYP_SEARCH_BYTES = 256;

function ascii(bytes: Uint8Array, start: number, end: number): string {
  return String.fromCharCode(...bytes.subarray(start, end));
}

function startsWith(bytes: Uint8Array, prefix: readonly number[], offset = 0): boolean {
  return prefix.every((byte, index) => bytes[offset + index] === byte);
}

/**
 * AVIF is an ISO BMFF file whose leading `ftyp` box names `avif` or `avis` as
 * its major or a compatible brand. HEIC uses the same container with other
 * brands, and is refused.
 */
function isAvif(bytes: Uint8Array): boolean {
  if (bytes.length < 16 || ascii(bytes, 4, 8) !== "ftyp") {
    return false;
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const searched = Math.min(view.getUint32(0), bytes.length, FTYP_SEARCH_BYTES);
  if (AVIF_BRANDS.has(ascii(bytes, 8, 12))) {
    return true;
  }
  for (let offset = 16; offset + 4 <= searched; offset += 4) {
    if (AVIF_BRANDS.has(ascii(bytes, offset, offset + 4))) {
      return true;
    }
  }
  return false;
}

/**
 * The image type from the file's leading bytes, or null for anything that is
 * not one of the supported raster formats. The name and declared content type
 * of an upload are never consulted.
 */
export function detectImageType(bytes: Uint8Array): ImageType | null {
  if (startsWith(bytes, [0xff, 0xd8, 0xff])) {
    return "jpeg";
  }
  if (startsWith(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) {
    return "png";
  }
  if (bytes.length >= 12 && ascii(bytes, 0, 4) === "RIFF" && ascii(bytes, 8, 12) === "WEBP") {
    return "webp";
  }
  if (bytes.length >= 6 && ["GIF87a", "GIF89a"].includes(ascii(bytes, 0, 6))) {
    return "gif";
  }
  if (isAvif(bytes)) {
    return "avif";
  }
  return null;
}

export function isImageType(value: string): value is ImageType {
  return IMAGE_TYPES.some((type) => type === value);
}
