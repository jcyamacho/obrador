import { describe, expect, it } from "bun:test";
import {
  changePasswordSchema,
  isExpiredTokenError,
  readResetLink,
  resetPasswordSchema,
} from "@/lib/password.ts";

const fieldErrors = (
  schema: typeof changePasswordSchema | typeof resetPasswordSchema,
  input: unknown,
) => {
  const result = schema.safeParse(input);
  return result.success
    ? {}
    : Object.fromEntries(result.error.issues.map((i) => [i.path[0], i.message]));
};

describe("changePasswordSchema", () => {
  const valid = {
    currentPassword: "old-secret",
    newPassword: "new-secret-1",
    confirmPassword: "new-secret-1",
  };

  it("accepts a new password that is long enough, repeated and different", () => {
    expect(changePasswordSchema.safeParse(valid).success).toBe(true);
  });

  it("reports a short password on the new password field", () => {
    const errors = fieldErrors(changePasswordSchema, {
      ...valid,
      newPassword: "short",
      confirmPassword: "short",
    });

    expect(Object.keys(errors)).toEqual(["newPassword"]);
  });

  it("reports a mismatch on the confirmation field", () => {
    const errors = fieldErrors(changePasswordSchema, { ...valid, confirmPassword: "new-secret-2" });

    expect(Object.keys(errors)).toEqual(["confirmPassword"]);
  });

  it("rejects the current password as the new one", () => {
    const same = {
      currentPassword: "old-secret",
      newPassword: "old-secret",
      confirmPassword: "old-secret",
    };

    expect(Object.keys(fieldErrors(changePasswordSchema, same))).toEqual(["newPassword"]);
  });
});

describe("resetPasswordSchema", () => {
  it("needs the password twice", () => {
    const errors = fieldErrors(resetPasswordSchema, {
      newPassword: "new-secret-1",
      confirmPassword: "",
    });

    expect(Object.keys(errors)).toEqual(["confirmPassword"]);
  });
});

describe("readResetLink", () => {
  it("is usable with a token", () => {
    expect(readResetLink({ token: "abc" })).toEqual({ state: "usable", token: "abc" });
  });

  it("is expired without a token", () => {
    expect(readResetLink({})).toEqual({ state: "expired" });
  });

  it("is expired when the auth server reports an invalid token, even with a token present", () => {
    expect(readResetLink({ token: "abc", error: "INVALID_TOKEN" })).toEqual({ state: "expired" });
  });
});

describe("isExpiredTokenError", () => {
  it("recognizes the auth server's invalid-token answer and nothing else", () => {
    expect(isExpiredTokenError({ code: "INVALID_TOKEN" })).toBe(true);
    expect(isExpiredTokenError({ code: "PASSWORD_TOO_SHORT" })).toBe(false);
    expect(isExpiredTokenError(null)).toBe(false);
  });
});
