import assert from "node:assert/strict";
import { test } from "bun:test";
import { createSettingsRoutes, type Settings, type SettingsStore } from "@/settings.ts";
import type { SessionUser } from "@/accounts/better-auth.ts";
import { mount } from "./mount.ts";

const hosts = ["app.example.com", "agent.example.com"];

const admin: SessionUser = {
  id: "user-1",
  email: "admin@example.com",
  role: "admin",
  mustChangePassword: false,
};

function memoryStore(initial: Settings = { signupEnabled: true }): SettingsStore {
  let current = initial;
  return {
    get: async () => current,
    set: async (value) => {
      current = value;
    },
  };
}

function post(headers: Record<string, string>, body: string = '{"signupEnabled":false}'): Request {
  return new Request("http://auth.internal/_auth/settings", {
    method: "POST",
    headers: {
      host: "app.example.com",
      "x-forwarded-host": "app.example.com",
      "x-forwarded-proto": "https",
      "content-type": "application/json",
      ...headers,
    },
    body,
  });
}

function routes(store: SettingsStore, user: SessionUser | null = null, recoveryEnabled = false) {
  const settings = createSettingsRoutes({
    store,
    recoveryEnabled,
    getSessionUser: async () => user,
  });
  return mount("/_auth/settings", settings, hosts);
}

async function run(request: Request, user: SessionUser | null, store = memoryStore()) {
  const response = await routes(store, user).request(request);
  const stored = await store.get();
  return { status: response.status, stored };
}

test("GET returns the stored setting and whether password recovery is available", async () => {
  const get = "http://auth.internal/_auth/settings";
  const withoutSmtp = await routes(memoryStore({ signupEnabled: false })).request(get);
  assert.equal(withoutSmtp.status, 200);
  assert.deepEqual(await withoutSmtp.json(), { signupEnabled: false, recoveryEnabled: false });

  const withSmtp = await routes(memoryStore({ signupEnabled: true }), null, true).request(get);
  assert.deepEqual(await withSmtp.json(), { signupEnabled: true, recoveryEnabled: true });
});

test("an admin on the same origin changes the setting", async () => {
  const result = await run(post({ origin: "https://app.example.com" }), admin);
  assert.deepEqual(result, { status: 200, stored: { signupEnabled: false } });
});

test("a request from another origin is rejected even with an admin session", async () => {
  const origins = [
    "https://evil.example",
    "https://agent.example.com",
    "http://app.example.com",
    "https://app.example.com.evil.example",
    "null",
  ];
  for (const origin of origins) {
    const result = await run(post({ origin }), admin);
    assert.deepEqual(result, { status: 403, stored: { signupEnabled: true } }, origin);
  }
});

test("a request without an Origin header is rejected", async () => {
  const result = await run(post({}), admin);
  assert.deepEqual(result, { status: 403, stored: { signupEnabled: true } });
});

test("a cross-site fetch is rejected even when Origin was forged to match", async () => {
  const request = post({ origin: "https://app.example.com", "sec-fetch-site": "cross-site" });
  const result = await run(request, admin);
  assert.equal(result.status, 403);
});

test("a form content type is rejected", async () => {
  const request = post({ origin: "https://app.example.com", "content-type": "text/plain" });
  const result = await run(request, admin);
  assert.deepEqual(result, { status: 400, stored: { signupEnabled: true } });
});

test("no session is 401 and a non-admin is 403", async () => {
  const anonymous = await run(post({ origin: "https://app.example.com" }), null);
  assert.deepEqual(anonymous, { status: 401, stored: { signupEnabled: true } });

  const user = await run(post({ origin: "https://app.example.com" }), { ...admin, role: "user" });
  assert.deepEqual(user, { status: 403, stored: { signupEnabled: true } });
});

test("a body that is not exactly the setting is rejected", async () => {
  const bodies = [
    "",
    "not json",
    "{}",
    '{"signupEnabled":"false"}',
    '{"signupEnabled":false,"x":1}',
  ];
  for (const body of bodies) {
    const result = await run(post({ origin: "https://app.example.com" }, body), admin);
    assert.deepEqual(result, { status: 400, stored: { signupEnabled: true } }, body);
  }
});
