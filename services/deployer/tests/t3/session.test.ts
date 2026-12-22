import assert from "node:assert/strict";
import { test } from "bun:test";
import { readBrowserLink } from "@/t3/session.ts";

// Answers as T3 Code does: the session cookie decides whether the browser is paired.
async function t3(_url: string, init: RequestInit): Promise<Response> {
  const cookies = new Headers(init.headers).get("cookie") ?? "";
  const authenticated = cookies.includes("t3_session=good");
  return Response.json({ authenticated, auth: { policy: "loopback-browser" } });
}

test("the browser is linked when T3 Code accepts its session cookie", async () => {
  assert.equal(await readBrowserLink("other=1; t3_session=good", t3), "linked");
  assert.equal(await readBrowserLink("t3_session=expired", t3), "not-linked");
  assert.equal(await readBrowserLink(undefined, t3), "not-linked");
});

test("T3 Code counts as unreachable while it is down or gives no session state", async () => {
  const down = () => Promise.reject(new Error("connection refused"));
  const failing = async () => new Response("starting", { status: 503 });
  const unknown = async () => Response.json({ state: "ok" });

  for (const send of [down, failing, unknown]) {
    assert.equal(await readBrowserLink("t3_session=good", send), "unreachable");
  }
});
