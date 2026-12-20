import sharp from "sharp";
import { detectImageType, type ImageType } from "./format.ts";
import { type ResizedVariant, VARIANT_WIDTHS } from "./variants.ts";

/**
 * Largest decoded image, counted over every frame of an animation. Checked
 * from the header before the pixels are decoded, against decompression bombs.
 */
export const MAX_PIXELS = 40_000_000;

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
 * frame, must stay within `MAX_PIXELS`. Returns the refusal, or null.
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
  if (header.width * header.height > MAX_PIXELS) {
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
  const options = { limitInputPixels: MAX_PIXELS } as const;
  try {
    const original = await sharp(bytes, { ...options, animated })
      .autoOrient()
      .toFormat(type)
      .toBuffer({ resolveWithObject: true });

    const resize = (width: number) =>
      sharp(bytes, options)
        .autoOrient()
        .resize({ width, withoutEnlargement: true })
        .webp()
        .toBuffer();
    const [sm, md, lg] = await Promise.all([
      resize(VARIANT_WIDTHS.sm),
      resize(VARIANT_WIDTHS.md),
      resize(VARIANT_WIDTHS.lg),
    ]);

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
