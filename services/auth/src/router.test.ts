import assert from "node:assert/strict";
import { test } from "bun:test";
import type { AuthGateway } from "./auth.ts";
import { createRouter, type RouterDeps } from "./router.ts";
import type { SessionUser } from "./verify.ts";

const forwarded = { "x-forwarded-host": "app.example.com", "x-forwarded-proto": "https" };

function router(overrides: Partial<RouterDeps> = {}, user: SessionUser | null = null) {
  const apiCalls: string[] = [];
  const auth: AuthGateway = {
    handle: async (request, proto) => {
      apiCalls.push(`${proto} ${new URL(request.url).pathname}`);
      return Response.json({ handledBy: "better-auth" });
    },
    getSessionUser: async () => user,
  };
  const handle = createRouter({
    hosts: ["app.example.com", "agent.example.com"],
    agentHost: "agent.example.com",
    auth,
    settings: { get: async () => ({ signupEnabled: true }), set: async () => {} },
    pingDatabase: async () => {},
    recoveryEnabled: false,
    providers: [],
    newNonce: () => "test-nonce",
    ...overrides,
  });
  const get = (path: string, headers: Record<string, string> = forwarded, method = "GET") =>
    handle(new Request(`http://auth.internal${path}`, { method, headers }));
  return { get, apiCalls };
}

test("requests under /_auth/api go to Better Auth with the scheme of the browser", async () => {
  const { get, apiCalls } = router();
  const response = await get("/_auth/api/get-session");
  assert.deepEqual(await response.json(), { handledBy: "better-auth" });
  assert.deepEqual(apiCalls, ["https /_auth/api/get-session"]);
});

test("an API request for an unknown host is answered 400 without reaching Better Auth", async () => {
  const { get, apiCalls } = router();
  const response = await get("/_auth/api/get-session", { "x-forwarded-host": "evil.example" });
  assert.equal(response.status, 400);
  assert.deepEqual(apiCalls, []);
});

test("a path that only starts like the API prefix is not routed to it", async () => {
  const { get, apiCalls } = router();
  const response = await get("/_auth/apix");
  assert.equal(response.status, 404);
  assert.deepEqual(apiCalls, []);
});

test("unknown paths are 404 and wrong methods are 405", async () => {
  const { get } = router();
  assert.equal((await get("/_auth/nothing")).status, 404);
  assert.equal((await get("/")).status, 404);

  const wrongMethod = await get("/_auth/login", forwarded, "POST");
  assert.equal(wrongMethod.status, 405);
  assert.equal(wrongMethod.headers.get("allow"), "GET");
});

test("every page is served and a hostile redirect parameter is replaced", async () => {
  const { get } = router();
  for (const name of ["login", "signup", "forgot-password", "reset-password"]) {
    const response = await get(`/_auth/${name}?redirect=${encodeURIComponent("//evil.example/x")}`);
    assert.equal(response.status, 200, name);
    const html = await response.text();
    assert.match(html, /data-redirect="\/"/, name);
    assert.doesNotMatch(html, /evil\.example/, name);
  }
});

test("the reset page treats a link without a token, or with an error, as invalid", async () => {
  const { get } = router();
  const valid = await get("/_auth/reset-password?token=abc");
  assert.match(await valid.text(), /name="newPassword"/);

  for (const query of ["", "?error=INVALID_TOKEN", "?token=abc&error=INVALID_TOKEN"]) {
    const response = await get(`/_auth/reset-password${query}`);
    assert.match(await response.text(), /This reset link does not work/, query);
  }
});

test("the change-password page sends a visitor without a session to the login page", async () => {
  const { get } = router();
  const response = await get("/_auth/change-password?redirect=/admin");
  assert.equal(response.status, 302);
  assert.equal(
    response.headers.get("location"),
    "https://app.example.com/_auth/login?redirect=%2F_auth%2Fchange-password%3Fredirect%3D%252Fadmin",
  );
});

test("the change-password page shows the banner only while the change is required", async () => {
  const user = { id: "u1", email: "a@example.com", role: "admin", mustChangePassword: true };
  const forced = await router({}, user).get("/_auth/change-password");
  assert.match(await forced.text(), /class="banner"/);

  const voluntary = await router({}, { ...user, mustChangePassword: false }).get(
    "/_auth/change-password",
  );
  assert.doesNotMatch(await voluntary.text(), /class="banner"/);
});

test("the health check reports a database failure as 503", async () => {
  const healthy = await router().get("/_auth/healthz", {});
  assert.equal(healthy.status, 200);

  const broken = router({
    pingDatabase: async () => {
      throw new Error("connection refused");
    },
  });
  assert.equal((await broken.get("/_auth/healthz", {})).status, 503);
});

test("an unexpected failure becomes a 500 without details", async () => {
  const { get } = router({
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

test("the page sends the bootstrap admin on the agent host to the panel, and nobody else", async () => {
  const admin = { id: "u1", email: "a@example.com", role: "admin", mustChangePassword: true };
  const agent = { "x-forwarded-host": "agent.example.com:8443", "x-forwarded-proto": "https" };

  const onAgent = await router({}, admin).get("/_auth/change-password", agent);
  assert.match(await onAgent.text(), /data-redirect="\/_obrador\/"/);

  const withTarget = await router({}, admin).get("/_auth/change-password?redirect=/x", agent);
  assert.match(await withTarget.text(), /data-redirect="\/x"/);

  const onApp = await router({}, admin).get("/_auth/change-password");
  assert.match(await onApp.text(), /data-redirect="\/"/);
});
