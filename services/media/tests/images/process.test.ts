import assert from "node:assert/strict";
import { test } from "bun:test";
import sharp from "sharp";
import {
  checkHeader,
  ImageRefusal,
  MAX_AVIF_PIXELS,
  MAX_PIXELS,
  processImage,
} from "@/images/process.ts";

const header = { format: "png", compression: undefined, width: 100, height: 100 };

test("the header decides: matching format and at most the pixel limit", () => {
  assert.equal(checkHeader("png", header), null);
  assert.equal(checkHeader("jpeg", header), "unsupported_type");
  assert.equal(checkHeader("png", { ...header, width: MAX_PIXELS, height: 1 }), null);
  assert.equal(
    checkHeader("png", { ...header, width: MAX_PIXELS + 1, height: 1 }),
    "too_many_pixels",
  );
  assert.equal(checkHeader("png", { ...header, width: 8000, height: 8000 }), "too_many_pixels");
  assert.equal(checkHeader("png", { ...header, width: undefined }), "undecodable");
});

test("AVIF must be AV1 inside HEIF; HEVC-coded HEIC is refused", () => {
  const heif = { format: "heif", width: 10, height: 10 };
  assert.equal(checkHeader("avif", { ...heif, compression: "av1" }), null);
  assert.equal(checkHeader("avif", { ...heif, compression: "hevc" }), "unsupported_type");
});

test("AVIF has a lower pixel limit, because its encoder needs far more memory", () => {
  const avif = { format: "heif", compression: "av1", height: 1 };
  assert.equal(checkHeader("avif", { ...avif, width: MAX_AVIF_PIXELS }), null);
  assert.equal(checkHeader("avif", { ...avif, width: MAX_AVIF_PIXELS + 1 }), "too_many_pixels");
});

test("SVG and TIFF decoders are blocked even when bytes reach libvips", async () => {
  const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"/>');
  const tiff = await sharp({ create: { width: 4, height: 4, channels: 3, background: "#000" } })
    .tiff()
    .toBuffer();
  for (const bytes of [svg, tiff]) {
    await assert.rejects(sharp(bytes).png().toBuffer(), /unsupported image format/);
  }
});

test("an animation over the pixel limit across its frames is refused", async () => {
  // Four frames of 4000x3000: each fits, all together are 48 megapixels.
  // Distinct colors, because the encoder merges identical frames.
  const frames = await Promise.all(
    ["#000", "#f00", "#0f0", "#00f"].map((background) =>
      sharp({ create: { width: 4000, height: 3000, channels: 3, background } })
        .png()
        .toBuffer(),
    ),
  );
  const gif = await sharp(frames, { join: { animated: true } })
    .gif()
    .toBuffer();
  assert.equal((await sharp(gif, { animated: true }).metadata()).pages, 4);
  const refusal = await processImage(gif, "gif").catch((error: unknown) => error);
  assert.ok(refusal instanceof ImageRefusal);
  assert.equal(refusal.reason, "too_many_pixels");
});
