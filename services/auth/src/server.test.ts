import assert from "node:assert/strict";
import { test } from "bun:test";
import { MAX_BODY_BYTES, serveOptions } from "./server.ts";

function options() {
  const handled: string[] = [];
  const errors: unknown[] = [];
  const handle = async (request: Request) => {
    handled.push(new URL(request.url).pathname);
    return new Response("handled");
  };
  return { handled, errors, serve: serveOptions(4100, handle, (error) => errors.push(error)) };
}

function post(headers: Record<string, string>): Request {
  return new Request("http://127.0.0.1:4100/_auth/api/sign-in/email", {
    method: "POST",
    headers,
    body: "{}",
  });
}

test("the server listens on loopback only, on the given port, without Bun's error page", () => {
  const { serve } = options();
  assert.equal(serve.hostname, "127.0.0.1");
  assert.equal(serve.port, 4100);
  assert.equal(serve.development, false);
});

test("bodies are capped at 100 KiB and idle connections outlive Traefik's 90 seconds", () => {
  const { serve } = options();
  assert.equal(serve.maxRequestBodySize, 100 * 1024);
  assert.ok(serve.idleTimeout > 90 && serve.idleTimeout <= 255, String(serve.idleTimeout));
});

test("a request that declares a body over the limit gets 413 and is not handled", async () => {
  const { serve, handled } = options();
  const response = await serve.fetch(post({ "content-length": String(MAX_BODY_BYTES + 1) }));
  assert.equal(response.status, 413);
  assert.deepEqual(handled, []);
});

test("a request within the limit reaches the handler", async () => {
  const { serve, handled } = options();
  const atLimit = await serve.fetch(post({ "content-length": String(MAX_BODY_BYTES) }));
  const withoutBody = await serve.fetch(new Request("http://127.0.0.1:4100/_auth/healthz"));
  assert.equal(await atLimit.text(), "handled");
  assert.equal(withoutBody.status, 200);
  assert.deepEqual(handled, ["/_auth/api/sign-in/email", "/_auth/healthz"]);
});

test("an error that escapes the handler is reported and answered 500 without details", async () => {
  const { serve, errors } = options();
  const failure = new Error("database password is hunter2");
  const response = serve.error(failure);
  assert.equal(response.status, 500);
  assert.doesNotMatch(await response.text(), /hunter2|database/);
  assert.deepEqual(errors, [failure]);
});
