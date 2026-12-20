import assert from "node:assert/strict";
import { test } from "bun:test";
import { sanitizeRedirect } from "@/origin/redirect.ts";
import { afterPasswordChange } from "@/pages/change-password.tsx";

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
