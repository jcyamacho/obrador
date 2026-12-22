import assert from "node:assert/strict";
import { test } from "bun:test";
import { decideBootstrap, isBlocked } from "@/accounts/bootstrap.ts";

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

test("a block holds until it expires, and one without an end holds forever", () => {
  const now = new Date("2026-06-01T12:00:00Z");
  const before = new Date("2026-06-01T11:59:59Z");
  const after = new Date("2026-06-01T12:00:01Z");

  assert.equal(isBlocked({ banned: true, banExpires: null }, now), true);
  assert.equal(isBlocked({ banned: true, banExpires: after }, now), true);
  assert.equal(isBlocked({ banned: true, banExpires: before }, now), false);
  assert.equal(isBlocked({ banned: false, banExpires: null }, now), false);
  assert.equal(isBlocked({ banned: null, banExpires: null }, now), false);
});
