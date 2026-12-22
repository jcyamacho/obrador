import assert from "node:assert/strict";
import { test } from "bun:test";
import type { SessionUser } from "@/accounts/better-auth.ts";
import { createUserRoutes } from "@/users.ts";
import { mount } from "./mount.ts";

const hosts = ["app.example.com"];
const sameOrigin = { origin: "https://app.example.com" };

const admin: SessionUser = {
  id: "admin-1",
  email: "admin@example.com",
  role: "admin",
  mustChangePassword: false,
};

async function reset(
  userId: string,
  caller: SessionUser | null,
  headers: Record<string, string> = sameOrigin,
) {
  const resets: string[] = [];
  const routes = createUserRoutes({
    getSessionUser: async () => caller,
    setTemporaryPassword: async (id) => {
      resets.push(id);
      return id === "user-1" ? "generated" : null;
    },
  });
  const response = await mount("/_auth/users", routes, hosts).request(
    `http://auth.internal/_auth/users/${userId}/temporary-password`,
    {
      method: "POST",
      headers: {
        "x-forwarded-host": "app.example.com",
        "x-forwarded-proto": "https",
        ...headers,
      },
    },
  );
  const body: unknown = await response.json();
  return { status: response.status, body, resets };
}

test("an admin gets the new password of another user", async () => {
  assert.deepEqual(await reset("user-1", admin), {
    status: 200,
    body: { temporaryPassword: "generated" },
    resets: ["user-1"],
  });
});

test("only an admin on the same origin can reset a password", async () => {
  const refusals = [
    await reset("user-1", null),
    await reset("user-1", { ...admin, id: "user-2", role: "user" }),
    await reset("user-1", admin, { origin: "https://evil.example" }),
    await reset("user-1", admin, {}),
  ];
  assert.deepEqual(
    refusals.map(({ status, resets }) => ({ status, resets })),
    [401, 403, 403, 403].map((status) => ({ status, resets: [] })),
  );
});

test("admins cannot reset their own password, which would sign them out", async () => {
  const { status, resets } = await reset(admin.id, admin);
  assert.deepEqual({ status, resets }, { status: 400, resets: [] });
});

test("an unknown user is 404", async () => {
  assert.equal((await reset("nobody", admin)).status, 404);
});
