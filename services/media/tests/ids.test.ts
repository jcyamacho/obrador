import assert from "node:assert/strict";
import { test } from "bun:test";
import { imageDir, variantPath } from "@/files.ts";
import { isImageId, newImageId, parseVariant } from "@/ids.ts";

test("new ids are 128 random bits in URL-safe characters", () => {
  const ids = Array.from({ length: 1000 }, newImageId);
  assert.equal(new Set(ids).size, ids.length);
  for (const id of ids) {
    assert.match(id, /^[A-Za-z0-9_-]{22}$/);
    assert.equal(isImageId(id), true);
  }
});

test("only well-formed ids are accepted, and only they can become a path", () => {
  const refused = [
    "",
    "..",
    "../../etc/passwd",
    `${"a".repeat(21)}/`,
    "a".repeat(23),
    `${"a".repeat(21)}.`,
  ];
  for (const value of refused) {
    assert.equal(isImageId(value), false, value);
    assert.throws(() => imageDir("/data/media/prod", value));
  }
  const id = "AbCdEfGhIjKlMnOpQrSt_-";
  assert.equal(imageDir("/data/media/prod", id), `/data/media/prod/Ab/${id}`);
  assert.equal(variantPath("/m", id, "original", "jpeg"), `/m/Ab/${id}/original.jpg`);
  assert.equal(variantPath("/m", id, "sm", "jpeg"), `/m/Ab/${id}/sm.webp`);
});

test("variants are original, sm, md and lg only", () => {
  for (const variant of ["original", "sm", "md", "lg"]) {
    assert.equal(parseVariant(variant), variant);
  }
  for (const value of ["xl", "SM", "original.jpg", "", "constructor", "__proto__"]) {
    assert.equal(parseVariant(value), null, value);
  }
});
