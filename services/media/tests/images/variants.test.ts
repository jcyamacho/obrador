import assert from "node:assert/strict";
import { test } from "bun:test";
import { variantSchema } from "@/images/variants.ts";

test("variants are original, sm, md and lg only", () => {
  for (const variant of ["original", "sm", "md", "lg"]) {
    assert.equal(variantSchema.safeParse(variant).data, variant);
  }
  for (const value of ["xl", "SM", "original.jpg", "", "constructor", "__proto__"]) {
    assert.equal(variantSchema.safeParse(value).success, false, value);
  }
});
