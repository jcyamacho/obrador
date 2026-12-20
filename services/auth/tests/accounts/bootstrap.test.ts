import assert from "node:assert/strict";
import { test } from "bun:test";
import { decideBootstrap } from "@/accounts/bootstrap.ts";

test("an empty installation gets its first admin", () => {
  assert.deepEqual(decideBootstrap({ roles: [], userIdWithAdminEmail: null }), { kind: "create" });
});

test("an existing admin is left alone, whatever ADMIN_EMAIL says", () => {
  assert.deepEqual(decideBootstrap({ roles: ["admin"], userIdWithAdminEmail: null }), {
    kind: "none",
  });
  assert.deepEqual(decideBootstrap({ roles: ["user,admin"], userIdWithAdminEmail: "u1" }), {
    kind: "none",
  });
});

test("a role that only contains the word admin is not an admin", () => {
  const state = { roles: ["administrator", "superadmin", null], userIdWithAdminEmail: null };
  assert.deepEqual(decideBootstrap(state), { kind: "create" });
});

test("with no admin left, the ADMIN_EMAIL account is promoted instead of duplicated", () => {
  assert.deepEqual(decideBootstrap({ roles: [], userIdWithAdminEmail: "u1" }), {
    kind: "promote",
    userId: "u1",
  });
});
