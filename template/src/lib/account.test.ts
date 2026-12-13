import { describe, expect, it } from "bun:test";
import { bioMaxLength, displayNameSchema, profileDetailsSchema } from "./account.ts";

describe("profileDetailsSchema", () => {
  it("trims the values and stores an empty field as null", () => {
    const details = profileDetailsSchema.parse({ bio: "  Hello  ", phone: "   " });

    expect(details).toEqual({ bio: "Hello", phone: null });
  });

  it("rejects a bio over the limit and accepts one at the limit", () => {
    const atLimit = { bio: "a".repeat(bioMaxLength), phone: "" };
    const overLimit = { bio: "a".repeat(bioMaxLength + 1), phone: "" };

    expect(profileDetailsSchema.safeParse(atLimit).success).toBe(true);
    expect(profileDetailsSchema.safeParse(overLimit).success).toBe(false);
  });

  it.each(["+34 600 123 456", "(555) 010-0199", "5550100"])("accepts the phone %j", (phone) => {
    expect(profileDetailsSchema.safeParse({ bio: "", phone }).success).toBe(true);
  });

  it.each(["call me", "12", "+", "555-0100 ext. 4", "+34 600 123 456 789 000 111"])(
    "rejects the malformed phone %j",
    (phone) => {
      expect(profileDetailsSchema.safeParse({ bio: "", phone }).success).toBe(false);
    },
  );
});

describe("displayNameSchema", () => {
  it("rejects a name that is only spaces", () => {
    expect(displayNameSchema.safeParse("   ").success).toBe(false);
  });
});
