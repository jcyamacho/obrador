import assert from "node:assert/strict";
import { test } from "bun:test";
import type { SessionUser } from "@/accounts/better-auth.ts";
import type { RequestOrigin } from "@/origin/hosts.ts";
import { createVerifyRoutes, decideVerify, type VerifyRoutesDeps } from "@/verify.tsx";
import { mount } from "./mount.ts";

const hosts = ["app.example.com", "agent.example.com"];
const agentOrigin = {
  proto: "https" as const,
  host: "agent.example.com",
  origin: "https://agent.example.com",
};

const admin: SessionUser = {
  id: "user-1",
  email: "admin@example.com",
  role: "admin",
  mustChangePassword: false,
};

test("an admin session passes", () => {
  const decision = decideVerify({
    origin: agentOrigin,
    forwardedUri: "/",
    requiredRole: "admin",
    user: admin,
  });
  assert.deepEqual(decision, { kind: "allow", user: admin });
});

test("no session redirects to the login page of the same host, keeping the target", () => {
  const decision = decideVerify({
    origin: agentOrigin,
    forwardedUri: "/threads/42?tab=diff",
    requiredRole: "admin",
    user: null,
  });
  assert.deepEqual(decision, {
    kind: "redirect",
    location: "https://agent.example.com/_auth/login?redirect=%2Fthreads%2F42%3Ftab%3Ddiff",
  });
});

test("a forwarded URI that is not a same-origin path does not reach the redirect", () => {
  for (const forwardedUri of ["//evil.example/", "https://evil.example/", null]) {
    const decision = decideVerify({
      origin: agentOrigin,
      forwardedUri,
      requiredRole: null,
      user: null,
    });
    assert.deepEqual(decision, {
      kind: "redirect",
      location: "https://agent.example.com/_auth/login?redirect=%2F",
    });
  }
});

test("an admin who must change the password is sent to the change-password page", () => {
  const decision = decideVerify({
    origin: agentOrigin,
    forwardedUri: "/_obrador/",
    requiredRole: "admin",
    user: { ...admin, mustChangePassword: true },
  });
  assert.deepEqual(decision, {
    kind: "redirect",
    location: "https://agent.example.com/_auth/change-password?redirect=%2F_obrador%2F",
  });
});

test("a signed-in user without the role is refused, not redirected", () => {
  for (const role of ["user", null, "administrator", ""]) {
    const decision = decideVerify({
      origin: agentOrigin,
      forwardedUri: "/",
      requiredRole: "admin",
      user: { ...admin, role },
    });
    assert.deepEqual(decision, { kind: "forbidden", reason: "missing-role" }, String(role));
  }
});

test("one of several roles is enough", () => {
  const decision = decideVerify({
    origin: agentOrigin,
    forwardedUri: "/",
    requiredRole: "admin",
    user: { ...admin, role: "user,admin" },
  });
  assert.equal(decision.kind, "allow");
});

test("without a required role any session passes", () => {
  const decision = decideVerify({
    origin: agentOrigin,
    forwardedUri: "/",
    requiredRole: null,
    user: { ...admin, role: "user" },
  });
  assert.equal(decision.kind, "allow");
});

test("an unknown host is refused even with a valid session", () => {
  const decision = decideVerify({
    origin: null,
    forwardedUri: "/",
    requiredRole: "admin",
    user: admin,
  });
  assert.deepEqual(decision, { kind: "forbidden", reason: "unknown-host" });
});

function verifyRequest(headers: Record<string, string>, query = "?role=admin"): Request {
  return new Request(`http://auth.internal/_auth/verify${query}`, {
    headers: { host: "127.0.0.1:4100", ...headers },
  });
}

async function verify(request: Request, verifyDeps: VerifyRoutesDeps): Promise<Response> {
  return mount("/_auth/verify", createVerifyRoutes(verifyDeps), hosts).request(request);
}

function deps(user: SessionUser | null) {
  const lookups: string[] = [];
  return {
    lookups,
    hosts,
    getSessionUser: async (_headers: Headers, origin: RequestOrigin) => {
      lookups.push(origin.proto);
      return user;
    },
  };
}

test("200 carries the identity headers that Traefik copies to the upstream", async () => {
  const response = await verify(
    verifyRequest({ "x-forwarded-host": "agent.example.com", "x-forwarded-proto": "https" }),
    deps(admin),
  );
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("x-auth-user-id"), "user-1");
  assert.equal(response.headers.get("x-auth-user-email"), "admin@example.com");
  assert.equal(response.headers.get("x-auth-user-role"), "admin");
});

test("the redirect is built from X-Forwarded-Proto, X-Forwarded-Host and X-Forwarded-Uri", async () => {
  const response = await verify(
    verifyRequest({
      "x-forwarded-host": "agent.example.com:8443",
      "x-forwarded-proto": "https",
      "x-forwarded-uri": "/pair?x=1",
    }),
    deps(null),
  );
  assert.equal(response.status, 302);
  assert.equal(
    response.headers.get("location"),
    "https://agent.example.com:8443/_auth/login?redirect=%2Fpair%3Fx%3D1",
  );
});

test("a WebSocket upgrade over TLS looks the session up as HTTPS", async () => {
  const fake = deps(admin);
  const response = await verify(
    verifyRequest({ "x-forwarded-host": "agent.example.com", "x-forwarded-proto": "wss" }),
    fake,
  );
  assert.equal(response.status, 200);
  assert.deepEqual(fake.lookups, ["https"]);
});

test("a forged host gets a 403 page: no redirect and no session lookup", async () => {
  const fake = deps(admin);
  const response = await verify(
    verifyRequest({ "x-forwarded-host": "evil.example", "x-forwarded-proto": "https" }),
    fake,
  );
  assert.equal(response.status, 403);
  assert.equal(response.headers.get("location"), null);
  assert.match(response.headers.get("content-type") ?? "", /text\/html/);
  assert.deepEqual(fake.lookups, []);
});

test("an admin of another host's accounts is refused without a session lookup", async () => {
  const fake = { ...deps(admin), hosts: ["app.example.com"] };
  const response = await verify(
    verifyRequest({ "x-forwarded-host": "agent.example.com", "x-forwarded-proto": "https" }),
    fake,
  );
  assert.equal(response.status, 403);
  assert.deepEqual(fake.lookups, []);
});

test("a non-admin gets a 403 page", async () => {
  const response = await verify(
    verifyRequest({ "x-forwarded-host": "agent.example.com" }),
    deps({ ...admin, role: "user" }),
  );
  assert.equal(response.status, 403);
  assert.match(await response.text(), /Access denied/);
});
