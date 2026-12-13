import { describe, expect, it } from "bun:test";
import { changePasswordPath, safeRedirectPath } from "./redirect.ts";

describe("safeRedirectPath", () => {
  it("keeps a path on this origin, with its query and hash", () => {
    expect(safeRedirectPath("/orders/7?page=2#top", "/account")).toBe("/orders/7?page=2#top");
  });

  it("falls back when there is no target", () => {
    expect(safeRedirectPath(undefined, "/account")).toBe("/account");
    expect(safeRedirectPath("", "/home")).toBe("/home");
  });

  it.each([
    "https://evil.example/login",
    "//evil.example/login",
    "/\\evil.example/login",
    "/\t/evil.example/login",
    "javascript:alert(1)",
    "account",
  ])("falls back for %j, which could leave this origin", (target) => {
    expect(safeRedirectPath(target, "/account")).toBe("/account");
  });
});

describe("changePasswordPath", () => {
  it("encodes the return path so its own query survives", () => {
    expect(changePasswordPath("/account?tab=password&x=1")).toBe(
      "/_auth/change-password?redirect=%2Faccount%3Ftab%3Dpassword%26x%3D1",
    );
  });
});
