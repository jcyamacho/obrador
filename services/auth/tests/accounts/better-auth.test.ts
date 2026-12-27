import assert from "node:assert/strict";
import { afterAll, test } from "bun:test";
import {
  type AuthDeps,
  changedPasswordUserId,
  createAuthFor,
  createAuthGateway,
  isPublicSignup,
  isUnchangedPassword,
} from "@/accounts/better-auth.ts";
import type { RequestOrigin } from "@/origin/hosts.ts";
import { parseEnv } from "@/env.ts";
import { openTestDatabase } from "../test-database.ts";

const source = {
  AUTH_DATABASE_URL: "file:/data/db/auth/auth.db",
  AUTH_SECRET: "k9!vQ2#xL7@mZ4$wN8^bT1&cR5*dY3(e",
  APP_HOST: "app.localhost",
  AGENT_HOST: "agent.localhost",
  ADMIN_EMAIL: "admin@example.com",
  ADMIN_PASSWORD: "initial-password",
};
const env = parseEnv(source);
const database = await openTestDatabase();
const deps: AuthDeps = {
  scope: "website",
  hosts: env.hosts,
  secret: env.secret,
  env,
  db: database.db,
  mailer: undefined,
  isSignupEnabled: async () => true,
};

afterAll(() => database.close());

function httpOrigin(host: string): RequestOrigin {
  return { proto: "http", host, origin: `http://${host}` };
}

function apiRequest(path: string, headers: Record<string, string>, body?: unknown): Request {
  return new Request(`http://auth.internal/_auth/api${path}`, {
    method: body === undefined ? "GET" : "POST",
    headers: { host: "127.0.0.1:4100", "content-type": "application/json", ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

test("the Drizzle schema has every table and column Better Auth will use", async () => {
  const context = await createAuthFor("http", deps).$context;
  assert.equal(typeof context.checkSchema, "function");
  await context.checkSchema?.();
});

test("session cookies are host-only and plain over HTTP, Secure over HTTPS", async () => {
  const http = await createAuthFor("http", deps).$context;
  assert.equal(http.authCookies.sessionToken.name, "better-auth.session_token");
  assert.equal(http.authCookies.sessionToken.attributes.secure, false);
  assert.equal(http.authCookies.sessionToken.attributes.domain, undefined);

  const https = await createAuthFor("https", deps).$context;
  assert.equal(https.authCookies.sessionToken.name, "__Secure-better-auth.session_token");
  assert.equal(https.authCookies.sessionToken.attributes.secure, true);
  assert.equal(https.authCookies.sessionToken.attributes.httpOnly, true);
});

test("COOKIE_DOMAIN puts the parent domain on the cookie and in its name", async () => {
  const shared = parseEnv({
    ...source,
    APP_HOST: "app.example.com",
    AGENT_HOST: "agent.example.com",
    COOKIE_DOMAIN: "example.com",
  });
  const context = await createAuthFor("https", { ...deps, env: shared }).$context;
  const { sessionToken } = context.authCookies;
  assert.equal(sessionToken.attributes.domain, "example.com");
  assert.equal(sessionToken.name, "__Secure-obrador.example.com.session_token");
});

test("the preview's session cookie has its own name and stays on its host", async () => {
  const shared = parseEnv({
    ...source,
    APP_HOST: "app.example.com",
    AGENT_HOST: "agent.example.com",
    COOKIE_DOMAIN: "example.com",
  });
  const context = await createAuthFor("https", {
    ...deps,
    scope: "preview",
    hosts: ["preview.example.com"],
    env: shared,
  }).$context;
  const { sessionToken } = context.authCookies;
  assert.equal(sessionToken.name, "__Secure-obrador-preview.session_token");
  assert.equal(sessionToken.attributes.domain, undefined);
});

test("the API answers under /_auth/api for a configured host, with or without a port", async () => {
  const gateway = createAuthGateway(deps);
  for (const host of ["app.localhost", "agent.localhost:8080"]) {
    const response = await gateway.handle(
      apiRequest("/ok", { "x-forwarded-host": host }),
      httpOrigin(host),
    );
    assert.equal(response.status, 200, host);
    assert.deepEqual(await response.json(), { ok: true });
  }
});

test("a request without a session cookie has no session", async () => {
  const gateway = createAuthGateway(deps);
  const headers = new Headers({ host: "127.0.0.1:4100", "x-forwarded-host": "app.localhost" });
  assert.equal(await gateway.getSessionUser(headers, httpOrigin("app.localhost")), null);

  const response = await gateway.handle(
    apiRequest("/get-session", { "x-forwarded-host": "app.localhost" }),
    httpOrigin("app.localhost"),
  );
  assert.equal(await response.json(), null);
});

test("a state-changing request is accepted from a configured origin only", async () => {
  const gateway = createAuthGateway(deps);
  const signOut = (origin: string) =>
    gateway.handle(
      apiRequest(
        "/sign-out",
        { "x-forwarded-host": "app.localhost:8080", cookie: "a=b", origin },
        {},
      ),
      httpOrigin("app.localhost:8080"),
    );

  assert.equal((await signOut("http://app.localhost:8080")).status, 200);
  assert.equal((await signOut("http://evil.example")).status, 403);
  // The website's accounts do not trust the preview, whose pages nobody has reviewed.
  assert.equal((await signOut("http://preview.localhost:8080")).status, 403);
  // The HTTP instance must not trust an HTTPS page, and the reverse.
  assert.equal((await signOut("https://app.localhost:8080")).status, 403);
});

test("changing the password to the same password is rejected", async () => {
  const gateway = createAuthGateway(deps);
  const response = await gateway.handle(
    apiRequest(
      "/change-password",
      { "x-forwarded-host": "app.localhost", origin: "http://app.localhost" },
      { currentPassword: "same-password", newPassword: "same-password" },
    ),
    httpOrigin("app.localhost"),
  );
  assert.equal(response.status, 400);
  const body: unknown = await response.json();
  assert.deepEqual(body, {
    code: "PASSWORD_UNCHANGED",
    message: "The new password must be different from the current one.",
  });
});

test("only a visitor's sign-up is gated by the signupEnabled setting", () => {
  assert.equal(isPublicSignup("/sign-up/email"), true);
  assert.equal(isPublicSignup("/callback/:id"), true);
  assert.equal(isPublicSignup("/admin/create-user"), false);
  assert.equal(isPublicSignup(undefined), false);
});

test("mustChangePassword is cleared only for a successful password change", () => {
  assert.equal(changedPasswordUserId({ token: null, user: { id: "user-1" } }), "user-1");
  assert.equal(changedPasswordUserId(new Error("Invalid password")), null);
  assert.equal(changedPasswordUserId(undefined), null);
  assert.equal(changedPasswordUserId({ user: null }), null);
  assert.equal(changedPasswordUserId({ status: true }), null);
});

test("isUnchangedPassword compares only two strings", () => {
  assert.equal(isUnchangedPassword({ currentPassword: "a", newPassword: "a" }), true);
  assert.equal(isUnchangedPassword({ currentPassword: "a", newPassword: "b" }), false);
  assert.equal(isUnchangedPassword({}), false);
  assert.equal(isUnchangedPassword(null), false);
});
