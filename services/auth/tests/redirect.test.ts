import assert from "node:assert/strict";
import { test } from "bun:test";
import { afterPasswordChange, sanitizeRedirect } from "@/redirect.ts";

test("a path on the same origin is kept with its query and fragment", () => {
  assert.equal(sanitizeRedirect("/"), "/");
  assert.equal(sanitizeRedirect("/app/items?page=2&q=a%20b#top"), "/app/items?page=2&q=a%20b#top");
  assert.equal(sanitizeRedirect("/_obrador/releases"), "/_obrador/releases");
});

test("a missing value falls back to the root", () => {
  assert.equal(sanitizeRedirect(null), "/");
  assert.equal(sanitizeRedirect(undefined), "/");
  assert.equal(sanitizeRedirect(""), "/");
});

test("anything that could leave the origin falls back to the root", () => {
  const attacks = [
    "https://evil.example/",
    "//evil.example/",
    "///evil.example/",
    "/\\evil.example/",
    "\\\\evil.example/",
    "/\t/evil.example/",
    "/\n/evil.example/",
    "/..//evil.example/",
    "/.//evil.example/",
    "/app/../..//evil.example",
    "javascript:alert(1)",
    "data:text/html,x",
    "evil.example",
    "app",
    " /app",
    "/\u0000app",
  ];
  for (const attack of attacks) {
    assert.equal(sanitizeRedirect(attack), "/", JSON.stringify(attack));
  }
});

test("the result never starts a scheme-relative URL", () => {
  const inputs = ["/a/..//b", "/%2F%2Fevil.example", "/@evil.example", "/:80"];
  for (const input of inputs) {
    const result = sanitizeRedirect(input);
    assert.ok(result.startsWith("/") && !result.startsWith("//"), `${input} -> ${result}`);
  }
});

const firstRun = { redirect: "/", initialChange: true, isAdmin: true, onAgentHost: true };

test("the initial change on the agent host with no target goes to the deployer panel", () => {
  assert.equal(afterPasswordChange(firstRun), "/_obrador/");
  // An absent `redirect` parameter is sanitized to the root before it gets here.
  assert.equal(
    afterPasswordChange({ ...firstRun, redirect: sanitizeRedirect(null) }),
    "/_obrador/",
  );
});

test("the initial change with a specific target keeps that target", () => {
  const redirect = "/_obrador/approvals";
  assert.equal(afterPasswordChange({ ...firstRun, redirect }), redirect);
});

test("a later change by the same admin, the app host and a non-admin keep the root", () => {
  assert.equal(afterPasswordChange({ ...firstRun, initialChange: false }), "/");
  assert.equal(afterPasswordChange({ ...firstRun, onAgentHost: false }), "/");
  assert.equal(afterPasswordChange({ ...firstRun, isAdmin: false }), "/");
});
