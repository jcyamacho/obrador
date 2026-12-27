import assert from "node:assert/strict";
import { test } from "bun:test";
import { detectImageType } from "@/images/format.ts";
import { makeImage } from "../test-support.ts";

const text = (value: string) => new TextEncoder().encode(value);

/** An ISO BMFF `ftyp` box with the given major and compatible brands. */
function ftyp(major: string, compatible: string[]): Uint8Array {
  const body = text(`ftyp${major}\0\0\0\0${compatible.join("")}`);
  const box = new Uint8Array(4 + body.length);
  new DataView(box.buffer).setUint32(0, box.length);
  box.set(body, 4);
  return box;
}

test("each supported format is recognised from its bytes", async () => {
  for (const type of ["jpeg", "png", "webp", "gif", "avif"] as const) {
    assert.equal(detectImageType(await makeImage(type, 8, 8)), type);
  }
});

test("AVIF is recognised by a major or compatible brand; HEIC is not", () => {
  assert.equal(detectImageType(ftyp("avif", ["mif1"])), "avif");
  assert.equal(detectImageType(ftyp("mif1", ["miaf", "avif"])), "avif");
  assert.equal(detectImageType(ftyp("avis", [])), "avif");
  assert.equal(detectImageType(ftyp("heic", ["mif1", "heic"])), null);
  assert.equal(detectImageType(ftyp("mif1", ["heix"])), null);
});

test("a brand counts only near the start of the file, however long the box says it is", () => {
  const filler = Array.from({ length: 1000 }, () => "mif1");

  assert.equal(detectImageType(ftyp("mif1", ["miaf", "avif", ...filler])), "avif");
  assert.equal(detectImageType(ftyp("mif1", [...filler, "avif"])), null);
});

test("documents, scripts and truncated headers are not images", () => {
  const refused = [
    text("<!doctype html><html></html>"),
    text('<?xml version="1.0"?><svg xmlns="http://www.w3.org/2000/svg"/>'),
    text("<svg onload=alert(1)>"),
    text("%PDF-1.7"),
    text("II*\0"),
    text("RIFF\0\0\0\0WAVE"),
    text("GIF8"),
    new Uint8Array([0xff, 0xd8]),
    new Uint8Array(0),
  ];
  for (const bytes of refused) {
    assert.equal(detectImageType(bytes), null, new TextDecoder().decode(bytes));
  }
});
