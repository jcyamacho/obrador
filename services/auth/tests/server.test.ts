import assert from "node:assert/strict";
import { test } from "bun:test";
import { serveOptions } from "@/server.ts";

function options() {
  const errors: unknown[] = [];
  const handle = async () => new Response("handled");
  return { errors, serve: serveOptions(4100, handle, (error) => errors.push(error)) };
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

test("an error that escapes the handler is reported and answered 500 without details", async () => {
  const { serve, errors } = options();
  const failure = new Error("database password is hunter2");
  const response = serve.error(failure);
  assert.equal(response.status, 500);
  assert.doesNotMatch(await response.text(), /hunter2|database/);
  assert.deepEqual(errors, [failure]);
});
