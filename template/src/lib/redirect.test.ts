import { describe, expect, it } from "bun:test";
import { changePasswordPath, safeRedirectPath } from "./redirect.ts";

describe("safeRedirectPath", () => {
  it("keeps a path on this origin, with its query and hash", () => {
    expect(safeRedirectPath("/app/notes?page=2#top")).toBe("/app/notes?page=2#top");
  });

  it("falls back when there is no target", () => {
    expect(safeRedirectPath(undefined)).toBe("/app");
    expect(safeRedirectPath("", "/home")).toBe("/home");
  });

  it.each([
    "https://evil.example/login",
    "//evil.example/login",
    "/\\evil.example/login",
    "/\t/evil.example/login",
    "javascript:alert(1)",
    "app",
  ])("falls back for %j, which could leave this origin", (target) => {
    expect(safeRedirectPath(target)).toBe("/app");
  });
});

describe("changePasswordPath", () => {
  it("encodes the return path so its own query survives", () => {
    expect(changePasswordPath("/app?tab=notes&x=1")).toBe(
      "/_auth/change-password?redirect=%2Fapp%3Ftab%3Dnotes%26x%3D1",
    );
  });
});
