import { expect, it } from "bun:test";
import { initials } from "@/lib/initials.ts";

it("takes the first character of the first and the last word", () => {
  expect(initials("ada maria lovelace")).toBe("AL");
  expect(initials(" ada ")).toBe("A");
  expect(initials("  ")).toBe("?");
});

it("keeps an emoji whole, also one made of several symbols", () => {
  expect(initials("Ada \u{1F680}")).toBe("A\u{1F680}");
  expect(initials("Ada \u{1F1EA}\u{1F1F8}x")).toBe("A\u{1F1EA}\u{1F1F8}");
});
