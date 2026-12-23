import { describe, expect, it } from "bun:test";
import { safeRedirectPath } from "@/lib/redirect.ts";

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
    "/..//evil.example/login",
    "/.//evil.example/login",
    "/orders/..//evil.example/login",
    "/%2e//evil.example/login",
    "/./\\evil.example/login",
    "javascript:alert(1)",
    "account",
  ])("falls back for %j, which could leave this origin", (target) => {
    expect(safeRedirectPath(target, "/account")).toBe("/account");
  });
});
