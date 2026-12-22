import { describe, expect, it } from "bun:test";
import { avatarSchema, displayNameSchema } from "@/lib/account.ts";

describe("avatarSchema", () => {
  it("drops an id and any other extra field in the request input", () => {
    const hostile = { imageId: "image-one-0000000000", id: "bo", email: "taken@example.com" };

    expect(avatarSchema.parse(hostile)).toEqual({ imageId: "image-one-0000000000" });
  });
});

describe("displayNameSchema", () => {
  it("rejects a name that is only spaces", () => {
    expect(displayNameSchema.safeParse("   ").success).toBe(false);
  });
});
