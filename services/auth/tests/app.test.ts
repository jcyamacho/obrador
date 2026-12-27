import assert from "node:assert/strict";
import { test } from "bun:test";
import type { AuthGateway, SessionUser } from "@/accounts/better-auth.ts";
import { type Accounts, type AppDeps, createApp, MAX_BODY_BYTES } from "@/app.ts";

const forwarded = { "x-forwarded-host": "app.example.com", "x-forwarded-proto": "https" };

type Overrides = Partial<AppDeps & Accounts>;

function app(overrides: Overrides = {}, user: SessionUser | null = null) {
  const apiCalls: string[] = [];
  const auth: AuthGateway = {
    handle: async (request, origin) => {
      apiCalls.push(`${origin.proto} ${new URL(request.url).pathname}`);
      return Response.json({ handledBy: "better-auth" });
    },
    getSession: async () => (user === null ? null : { id: "session-1", user }),
    getSessionUser: async () => user,
    providers: [],
  };
  const website: Accounts = {
    auth,
    settings: { get: async () => ({ signupEnabled: true }), set: async () => {} },
    setTemporaryPassword: async () => null,
    ...overrides,
  };
  const handle = createApp({
    hosts: ["app.example.com", "agent.example.com"],
    agentHost: "agent.example.com",
    siteName: undefined,
    website,
    preview: undefined,
    secret: "a-secret",
    pingDatabase: async () => {},
    recoveryEnabled: false,
    findSessionUser: async () => null,
    ...overrides,
  });
  const get = (path: string, headers: Record<string, string> = forwarded, method = "GET") =>
    handle.request(`http://auth.internal${path}`, { method, headers });
  const post = (path: string, headers: Record<string, string>) =>
    handle.fetch(
      new Request(`http://auth.internal${path}`, { method: "POST", headers, body: "{}" }),
    );
  const send = (path: string, init: RequestInit) =>
    handle.request(`http://auth.internal${path}`, init);
  return { get, post, send, apiCalls };
}

test("requests under /_auth/api go to Better Auth with the scheme of the browser", async () => {
  const { get, apiCalls } = app();
  const response = await get("/_auth/api/get-session");
  assert.deepEqual(await response.json(), { handledBy: "better-auth" });
  assert.deepEqual(apiCalls, ["https /_auth/api/get-session"]);
});

test("an API request for an unknown host is answered 400 without reaching Better Auth", async () => {
  const { get, apiCalls } = app();
  const response = await get("/_auth/api/get-session", { "x-forwarded-host": "evil.example" });
  assert.equal(response.status, 400);
  assert.deepEqual(apiCalls, []);
});

test("a path that only starts like the API prefix is not routed to it", async () => {
  const { get, apiCalls } = app();
  const response = await get("/_auth/apix");
  assert.equal(response.status, 404);
  assert.deepEqual(apiCalls, []);
});

test("the pages show the name of the installation, or Obrador without one", async () => {
  const brandOf = async (siteName: string | undefined) => {
    const response = await app({ siteName }).get("/_auth/login");
    return /<p class="brand">([^<]*)</.exec(await response.text())?.[1];
  };

  assert.equal(await brandOf("Pan & Sal"), "Pan &amp; Sal");
  assert.equal(await brandOf(undefined), "Obrador");
});

test("unknown paths are 404 and wrong methods are 405", async () => {
  const { get } = app();
  assert.equal((await get("/_auth/nothing")).status, 404);
  assert.equal((await get("/")).status, 404);
  assert.equal((await get("/_auth/nothing")).headers.get("cache-control"), "no-store");

  const wrongMethod = await get("/_auth/login", forwarded, "POST");
  assert.equal(wrongMethod.status, 405);
  assert.equal(wrongMethod.headers.get("allow"), "GET, HEAD");
});

test("a request that declares a body over the limit gets 413 and does not reach Better Auth", async () => {
  const { post, apiCalls } = app();
  const tooLarge = await post("/_auth/api/sign-in/email", {
    ...forwarded,
    "content-length": String(MAX_BODY_BYTES + 1),
  });
  assert.equal(tooLarge.status, 413);
  assert.deepEqual(apiCalls, []);

  const atLimit = await post("/_auth/api/sign-in/email", {
    ...forwarded,
    "content-length": String(MAX_BODY_BYTES),
  });
  assert.equal(atLimit.status, 200);
  assert.deepEqual(apiCalls, ["https /_auth/api/sign-in/email"]);
});

test("the health check reports a database failure as 503", async () => {
  const healthy = await app().get("/_auth/healthz", {});
  assert.equal(healthy.status, 200);

  const broken = app({
    pingDatabase: async () => {
      throw new Error("connection refused");
    },
  });
  assert.equal((await broken.get("/_auth/healthz", {})).status, 503);
});

test("without the preview's accounts, the preview is closed and the website works", async () => {
  const { get } = app({ preview: { host: "preview.example.com", accounts: null } });
  const preview = { ...forwarded, "x-forwarded-host": "preview.example.com" };

  for (const path of ["/_auth/verify/preview", "/_auth/api/get-session"]) {
    assert.equal((await get(path, preview)).status, 503, path);
  }
  assert.equal((await get("/_auth/api/get-session")).status, 200);
});

test("an unexpected failure becomes a 500 without details", async () => {
  const { get } = app({
    settings: {
      get: async () => {
        throw new Error("secret detail");
      },
      set: async () => {},
    },
  });
  const response = await get("/_auth/login");
  assert.equal(response.status, 500);
  assert.doesNotMatch(await response.text(), /secret detail/);
});

test("any method under /_auth/api goes to Better Auth, which answers it", async () => {
  const { get, apiCalls } = app();
  const response = await get("/_auth/api/get-session", forwarded, "PUT");
  assert.equal(response.status, 200);
  assert.deepEqual(apiCalls, ["https /_auth/api/get-session"]);
});

test("a body that cannot be read is refused with a JSON message like every other refusal", async () => {
  const admin = { id: "u1", email: "a@example.com", role: "admin", mustChangePassword: false };
  const { send } = app({}, admin);
  const headers = { ...forwarded, origin: "https://app.example.com" };

  const malformed = await send("/_auth/settings", {
    method: "POST",
    headers: { ...headers, "content-type": "application/json" },
    body: "{",
  });
  assert.equal(malformed.status, 400);
  assert.match(malformed.headers.get("content-type") ?? "", /application\/json/);
  assert.equal(typeof (await malformed.json()).message, "string");

  const twoTypes = await send("/_auth/settings", {
    method: "POST",
    headers: { ...headers, "content-type": "application/json, text/plain" },
    body: "{}",
  });
  assert.equal(twoTypes.status, 400);
  assert.equal(typeof (await twoTypes.json()).message, "string");
});
