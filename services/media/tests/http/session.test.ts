import assert from "node:assert/strict";
import { test } from "bun:test";
import { AUTH_SESSION_URL, createSessionLookup, parseSession } from "@/http/session.ts";

test("the answer of the auth server becomes the caller, with the admin role among several", () => {
  assert.equal(parseSession(null), null);
  assert.deepEqual(parseSession({ user: { id: "u1", role: "user" }, session: {} }), {
    id: "u1",
    isAdmin: false,
    mustChangePassword: false,
  });
  assert.deepEqual(
    parseSession({ user: { id: "u2", role: "user, admin", mustChangePassword: true } }),
    {
      id: "u2",
      isAdmin: true,
      mustChangePassword: true,
    },
  );
  assert.equal(parseSession({ user: { id: "u3", role: null } })?.isAdmin, false);
  assert.equal(parseSession({ user: { id: "u4", role: "administrator" } })?.isAdmin, false);
  assert.throws(() => parseSession({ user: {} }));
});

test("the lookup forwards only the cookie and forwarded host and proto", async () => {
  const calls: { url: string; headers: Headers }[] = [];
  const fakeFetch = (async (url: string, init: RequestInit) => {
    calls.push({ url, headers: new Headers(init.headers) });
    return Response.json({ user: { id: "u1", role: "admin" } });
  }) as unknown as typeof fetch;

  const lookUp = createSessionLookup(fakeFetch);
  const user = await lookUp(
    new Headers({
      cookie: "a=b",
      "x-forwarded-host": "app.example.com",
      "x-forwarded-proto": "https",
      authorization: "Bearer x",
      origin: "https://app.example.com",
    }),
  );
  assert.deepEqual(user, { id: "u1", isAdmin: true, mustChangePassword: false });
  assert.equal(calls[0]?.url, AUTH_SESSION_URL);
  assert.deepEqual(Object.fromEntries(calls[0]?.headers ?? []), {
    cookie: "a=b",
    "x-forwarded-host": "app.example.com",
    "x-forwarded-proto": "https",
  });
});

test("an auth server error rejects instead of reading as signed out", async () => {
  const failing = (async () => new Response("down", { status: 502 })) as unknown as typeof fetch;
  await assert.rejects(createSessionLookup(failing)(new Headers()));
});
