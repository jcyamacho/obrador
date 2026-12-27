import sharp from "sharp";
import { detectImageType, type ImageType } from "./format.ts";
import { type ResizedVariant, VARIANT_WIDTHS } from "./variants.ts";

/**
 * Largest decoded image, counted over every frame of an animation. Checked
 * from the header before the pixels are decoded, against decompression bombs.
 */
export const MAX_PIXELS = 40_000_000;

/**
 * The AV1 encoder holds about 50 bytes per pixel, several times what the other formats need, and
 * a file of 1 KB can declare any size.
 */
export const MAX_AVIF_PIXELS = 16_000_000;

/**
 * From 0 to 9. The default of 4 takes 18 seconds for a detailed photo of 12 megapixels, and
 * sharp's `timeout` cannot interrupt the encoder. This takes 3, for a file about 5% larger.
 */
const AVIF_EFFORT = 2;

/**
 * A progressive JPEG draws the whole image again in each scan, and a file of 130 KB can hold
 * hundreds of them. Cameras and editors write about 10.
 */
const MAX_JPEG_SCANS = 100;

const SCAN_MARKER = Buffer.from([0xff, 0xda, 0x00]);

/**
 * Whether a JPEG has more scans than `MAX_JPEG_SCANS`. It counts the headers of scans anywhere in
 * the file, because a photo can hold a second JPEG, such as the gain map of Ultra HDR. A decoder
 * accepts only a header whose length, 6 + 2n, fits its number of components n, from 1 to 4.
 */
function hasTooManyScans(bytes: Uint8Array): boolean {
  const file = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let scans = 0;
  let at = file.indexOf(SCAN_MARKER);

  while (at !== -1 && scans <= MAX_JPEG_SCANS) {
    const length = file[at + 3] ?? 0;
    const components = file[at + 4] ?? 0;
    if (components >= 1 && components <= 4 && length === 6 + 2 * components) {
      scans += 1;
    }
    at = file.indexOf(SCAN_MARKER, at + SCAN_MARKER.length);
  }
  return scans > MAX_JPEG_SCANS;
}

function pixelLimit(type: ImageType): number {
  return type === "avif" ? MAX_AVIF_PIXELS : MAX_PIXELS;
}

export type RefusalReason = "unsupported_type" | "undecodable" | "too_many_pixels";

/** An upload that must be refused, and why. */
export class ImageRefusal extends Error {
  readonly reason: RefusalReason;

  constructor(reason: RefusalReason) {
    super(`The image was refused: ${reason}`);
    this.reason = reason;
  }
}

// Only the raster decoders of the five formats may run, whatever the bytes look
// like to libvips. The type check before decoding already refuses everything
// else; this keeps SVG, TIFF and the rest out even if that check were wrong.
// Ultra HDR is a JPEG with a gain map, as recent phones write it, and libvips
// gives it its own loader.
sharp.block({ operation: ["VipsForeignLoad"] });
sharp.unblock({
  operation: [
    "VipsForeignLoadJpegBuffer",
    "VipsForeignLoadUhdrBuffer",
    "VipsForeignLoadPngBuffer",
    "VipsForeignLoadWebpBuffer",
    "VipsForeignLoadNsgifBuffer",
    "VipsForeignLoadHeifBuffer",
  ],
});
// Each upload is decoded once; libvips' operation cache would only hold memory.
sharp.cache(false);

export type ImageHeader = {
  /** The format libvips recognised, as `sharp().metadata()` names it. */
  format: string | undefined;
  /** For HEIF containers: `av1` for AVIF, `hevc` for HEIC. */
  compression: string | undefined;
  width: number | undefined;
  /** Height of all frames together for an animation read with `animated: true`. */
  height: number | undefined;
};

const SHARP_FORMATS: Record<ImageType, string> = {
  jpeg: "jpeg",
  png: "png",
  webp: "webp",
  gif: "gif",
  avif: "heif",
};

/**
 * Whether an image may be decoded, from its header only: the format libvips
 * sees must be the one the magic bytes named, and the decoded size, over every
 * frame, must stay within the limit of its format. Returns the refusal, or null.
 */
export function checkHeader(type: ImageType, header: ImageHeader): RefusalReason | null {
  const formatMatches =
    header.format === SHARP_FORMATS[type] && (type !== "avif" || header.compression === "av1");
  if (!formatMatches) {
    return "unsupported_type";
  }
  if (header.width === undefined || header.height === undefined) {
    return "undecodable";
  }
  if (header.width * header.height > pixelLimit(type)) {
    return "too_many_pixels";
  }
  return null;
}

export type ProcessedImage = {
  type: ImageType;
  /** Size after EXIF orientation; for an animation, the size of one frame. */
  width: number;
  height: number;
  original: Uint8Array;
  variants: Record<ResizedVariant, Uint8Array>;
};

async function readHeader(bytes: Uint8Array, animated: boolean): Promise<ImageHeader> {
  const metadata = await sharp(bytes, { animated }).metadata();
  return {
    format: metadata.format,
    compression: metadata.compression,
    width: metadata.width,
    height: metadata.height,
  };
}

/**
 * Re-encodes an upload whose type was detected from its bytes: the original in
 * its own format, animated GIFs kept animated, and the WebP variants from the
 * first frame. EXIF orientation is applied first and all metadata is dropped.
 * Throws `ImageRefusal` for an image that must be refused.
 */
export async function processImage(bytes: Uint8Array, type: ImageType): Promise<ProcessedImage> {
  const animated = type === "gif";

  if (type === "jpeg" && hasTooManyScans(bytes)) {
    throw new ImageRefusal("undecodable");
  }

  const header = await readHeader(bytes, animated).catch(() => null);
  if (header === null) {
    throw new ImageRefusal("undecodable");
  }
  const refusal = checkHeader(type, header);
  if (refusal !== null) {
    throw new ImageRefusal(refusal);
  }

  // `limitInputPixels` repeats the header check inside libvips. Without
  // `withMetadata` or `keepExif`, sharp writes no EXIF, XMP or ICC data.
  const options = { limitInputPixels: pixelLimit(type) } as const;
  try {
    const original = await sharp(bytes, { ...options, animated })
      .autoOrient()
      .toFormat(type, type === "avif" ? { effort: AVIF_EFFORT } : {})
      .toBuffer({ resolveWithObject: true });

    const resize = (width: number) =>
      sharp(bytes, options)
        .autoOrient()
        .resize({ width, withoutEnlargement: true })
        .webp()
        .toBuffer();
    // One after another: each of them decodes the whole image again.
    const sm = await resize(VARIANT_WIDTHS.sm);
    const md = await resize(VARIANT_WIDTHS.md);
    const lg = await resize(VARIANT_WIDTHS.lg);

    return {
      type,
      width: original.info.width,
      height: original.info.pageHeight ?? original.info.height,
      original: original.data,
      variants: { sm, md, lg },
    };
  } catch {
    throw new ImageRefusal("undecodable");
  }
}

/**
 * Re-encodes an upload. The type comes from the bytes only, never from a file name or a
 * declared content type. Throws `ImageRefusal` for an image that must be refused.
 */
export async function decodeImage(bytes: Uint8Array): Promise<ProcessedImage> {
  const type = detectImageType(bytes);
  if (type === null) {
    throw new ImageRefusal("unsupported_type");
  }
  return processImage(bytes, type);
}
