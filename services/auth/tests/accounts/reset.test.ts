import assert from "node:assert/strict";
import { afterAll, test } from "bun:test";
import { generateId } from "better-auth";
import { hashPassword } from "better-auth/crypto";
import { createAuthGateway, resetLinkTarget } from "@/accounts/better-auth.ts";
import { bootstrapAdmin } from "@/accounts/bootstrap.ts";
import { parseEnv } from "@/env.ts";
import type { MailMessage } from "@/accounts/mail.ts";
import { openTestDatabase } from "../test-database.ts";

// Password recovery with SMTP configured: the real Better Auth instances on a
// real SQLite file, with a mailer that keeps the messages instead of sending.
const env = parseEnv({
  AUTH_DATABASE_URL: "file:/data/db/auth/auth.db",
  AUTH_SECRET: "k9!vQ2#xL7@mZ4$wN8^bT1&cR5*dY3(e",
  APP_HOST: "app.localhost",
  AGENT_HOST: "agent.localhost",
  ADMIN_EMAIL: "admin@example.com",
  ADMIN_PASSWORD: "initial-password",
});

const database = await openTestDatabase();
const sent: MailMessage[] = [];
const auth = createAuthGateway({
  scope: "website",
  hosts: env.hosts,
  secret: env.secret,
  env,
  db: database.db,
  mailer: {
    send: async (message) => {
      sent.push(message);
    },
  },
  isSignupEnabled: async () => true,
});
await bootstrapAdmin({
  db: database.db,
  admin: env.admin,
  hashPassword,
  newId: () => generateId(),
});

afterAll(() => database.close());

let clientAddress = 0;

function api(path: string, host: string, body?: unknown): Promise<Response> {
  clientAddress += 1;
  const request = new Request(`http://${host}/_auth/api${path}`, {
    method: body === undefined ? "GET" : "POST",
    headers: {
      host,
      "x-forwarded-host": host,
      "x-forwarded-proto": "http",
      "x-forwarded-for": `198.51.100.${clientAddress}`,
      origin: `http://${host}`,
      "content-type": "application/json",
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return auth.handle(request, { proto: "http", host, origin: `http://${host}` });
}

async function requestReset(host: string, redirectTo: string | undefined) {
  sent.length = 0;
  const response = await api("/request-password-reset", host, {
    email: "admin@example.com",
    redirectTo,
  });
  const link = sent[0]?.text.match(/https?:\/\/\S+/)?.[0];
  return { status: response.status, link };
}

/** Opens the emailed link the way a browser would and returns where it lands. */
async function follow(link: string): Promise<string | null> {
  const url = new URL(link);
  const response = await api(`${url.pathname.replace("/_auth/api", "")}${url.search}`, url.host);
  assert.equal(response.status, 302);
  return response.headers.get("location");
}

test("a reset asked from the app's own page leads back to that page on the same host", async () => {
  const { status, link } = await requestReset("app.localhost", "/reset-password");
  assert.equal(status, 200);
  assert.ok(link?.startsWith("http://app.localhost/_auth/api/reset-password/"), link);

  const landing = new URL((await follow(link ?? "")) ?? "");
  assert.equal(landing.origin, "http://app.localhost");
  assert.equal(landing.pathname, "/reset-password");
  assert.ok(landing.searchParams.get("token"));
});

test("the token from the link sets a new password that then signs in", async () => {
  const { link } = await requestReset("app.localhost", "/reset-password");
  const token = new URL((await follow(link ?? "")) ?? "").searchParams.get("token");

  const reset = await api("/reset-password", "app.localhost", {
    token,
    newPassword: "chosen-after-reset",
  });
  assert.equal(reset.status, 200);

  const signIn = await api("/sign-in/email", "app.localhost", {
    email: "admin@example.com",
    password: "chosen-after-reset",
  });
  assert.equal(signIn.status, 200);
});

test("the admin's fallback page keeps working on the agent host", async () => {
  const redirectTo = "/_auth/reset-password?redirect=%2F";
  const { status, link } = await requestReset("agent.localhost", redirectTo);
  assert.equal(status, 200);

  const landing = new URL((await follow(link ?? "")) ?? "");
  assert.equal(landing.origin, "http://agent.localhost");
  assert.equal(landing.pathname, "/_auth/reset-password");
  assert.equal(landing.searchParams.get("redirect"), "/");
  assert.ok(landing.searchParams.get("token"));
});

test("an expired or unknown token lands on the same page with an error and no token", async () => {
  const link =
    "http://app.localhost/_auth/api/reset-password/unknown?callbackURL=%2Freset-password";
  const landing = new URL((await follow(link)) ?? "");
  assert.equal(`${landing.origin}${landing.pathname}`, "http://app.localhost/reset-password");
  assert.equal(landing.searchParams.get("error"), "INVALID_TOKEN");
  assert.equal(landing.searchParams.get("token"), null);
});

test("a reset page on another site or another host is refused and no email is sent", async () => {
  const targets = [
    "https://evil.example/reset-password",
    "//evil.example/reset-password",
    "http://agent.localhost/reset-password",
    "http://app.localhost/reset-password",
    "/\\evil.example",
    "reset-password",
  ];
  for (const redirectTo of targets) {
    const { status, link } = await requestReset("app.localhost", redirectTo);
    assert.ok(status === 400 || status === 403, `${redirectTo} -> ${status}`);
    assert.equal(link, undefined, redirectTo);
  }
});

test("an emailed link cannot be rewritten to land on another site or host", async () => {
  const { link } = await requestReset("app.localhost", "/reset-password");
  for (const target of ["https://evil.example/x", "http://agent.localhost/reset-password"]) {
    const url = new URL(link ?? "");
    url.searchParams.set("callbackURL", target);
    const response = await api(`${url.pathname.replace("/_auth/api", "")}${url.search}`, url.host);
    assert.ok(
      response.status === 400 || response.status === 403,
      `${target} -> ${response.status}`,
    );
    assert.equal(response.headers.get("location"), null);
  }
});

test("only the two reset endpoints carry a reset page to validate", () => {
  const body = { redirectTo: "/a" };
  const query = { callbackURL: "/b" };
  assert.equal(resetLinkTarget("/request-password-reset", body, query), "/a");
  assert.equal(resetLinkTarget("/reset-password/:token", body, query), "/b");
  assert.equal(resetLinkTarget("/sign-in/email", body, query), undefined);
  assert.equal(resetLinkTarget("/request-password-reset", null, null), undefined);
});
