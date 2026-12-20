import assert from "node:assert/strict";
import { test } from "bun:test";
import type { SessionUser } from "@/accounts/better-auth.ts";
import { createPageRoutes } from "@/pages/routes.tsx";
import { mount } from "../mount.ts";

const forwarded = { "x-forwarded-host": "app.example.com", "x-forwarded-proto": "https" };

function pages(user: SessionUser | null = null) {
  const routes = createPageRoutes({
    agentHost: "agent.example.com",
    getSessionUser: async () => user,
    settings: { get: async () => ({ signupEnabled: true }), set: async () => {} },
    recoveryEnabled: false,
    providers: [],
  });
  const app = mount("/_auth", routes, ["app.example.com", "agent.example.com"]);
  const get = async (path: string, headers: Record<string, string> = forwarded, method = "GET") =>
    app.request(`http://auth.internal${path}`, { headers, method });
  return { get };
}

test("every page is served and a hostile redirect parameter is replaced", async () => {
  const { get } = pages();
  for (const name of ["login", "signup", "forgot-password", "reset-password"]) {
    const response = await get(`/_auth/${name}?redirect=${encodeURIComponent("//evil.example/x")}`);
    assert.equal(response.status, 200, name);
    const html = await response.text();
    assert.match(html, /data-redirect="\/"/, name);
    assert.doesNotMatch(html, /evil\.example/, name);
  }
});

test("the reset page treats a link without a token, or with an error, as invalid", async () => {
  const { get } = pages();
  const valid = await get("/_auth/reset-password?token=abc");
  assert.match(await valid.text(), /name="newPassword"/);

  for (const query of ["", "?error=INVALID_TOKEN", "?token=abc&error=INVALID_TOKEN"]) {
    const response = await get(`/_auth/reset-password${query}`);
    assert.match(await response.text(), /This reset link does not work/, query);
  }
});

test("the change-password page sends a visitor without a session to the login page", async () => {
  const { get } = pages();
  const response = await get("/_auth/change-password?redirect=/admin");
  assert.equal(response.status, 302);
  assert.equal(
    response.headers.get("location"),
    "https://app.example.com/_auth/login?redirect=%2F_auth%2Fchange-password%3Fredirect%3D%252Fadmin",
  );
});

test("the change-password page shows the banner only while the change is required", async () => {
  const user = { id: "u1", email: "a@example.com", role: "admin", mustChangePassword: true };
  const forced = await pages(user).get("/_auth/change-password");
  assert.match(await forced.text(), /class="banner"/);

  const voluntary = await pages({ ...user, mustChangePassword: false }).get(
    "/_auth/change-password",
  );
  assert.doesNotMatch(await voluntary.text(), /class="banner"/);
});

test("the page sends the bootstrap admin on the agent host to the panel, and nobody else", async () => {
  const admin = { id: "u1", email: "a@example.com", role: "admin", mustChangePassword: true };
  const agent = { "x-forwarded-host": "agent.example.com:8443", "x-forwarded-proto": "https" };

  const onAgent = await pages(admin).get("/_auth/change-password", agent);
  assert.match(await onAgent.text(), /data-redirect="\/_obrador\/"/);

  const withTarget = await pages(admin).get("/_auth/change-password?redirect=/x", agent);
  assert.match(await withTarget.text(), /data-redirect="\/x"/);

  const onApp = await pages(admin).get("/_auth/change-password");
  assert.match(await onApp.text(), /data-redirect="\/"/);
});

test("a HEAD request gets the headers of the page without its body", async () => {
  const { get } = pages();
  const response = await get("/_auth/login", forwarded, "HEAD");
  assert.equal(response.status, 200);
  assert.match(response.headers.get("content-type") ?? "", /text\/html/);
  assert.ok(response.headers.get("content-security-policy"));
  assert.equal(await response.text(), "");
});
