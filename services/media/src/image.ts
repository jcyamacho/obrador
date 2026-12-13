import sharp from "sharp";
import type { ErrorKind } from "./errors.ts";
import { MediaError } from "./errors.ts";
import type { ResizedVariant } from "./ids.ts";
import type { ImageType } from "./image-type.ts";
import { MAX_PIXELS, VARIANT_WIDTHS } from "./limits.ts";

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
export function checkHeader(type: ImageType, header: ImageHeader): ErrorKind | null {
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
 * Throws `MediaError` for an image that must be refused.
 */
export async function processImage(bytes: Uint8Array, type: ImageType): Promise<ProcessedImage> {
  const animated = type === "gif";

  const header = await readHeader(bytes, animated).catch(() => null);
  if (header === null) {
    throw new MediaError("undecodable");
  }
  const refusal = checkHeader(type, header);
  if (refusal !== null) {
    throw new MediaError(refusal);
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
    throw new MediaError("undecodable");
  }
}
