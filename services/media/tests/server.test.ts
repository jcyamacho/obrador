import assert from "node:assert/strict";
import { test } from "bun:test";
import { DEFAULT_LIMITS, uploadBodyCap } from "@/limits.ts";

const MAX_FILE_BYTES = DEFAULT_LIMITS.maxFileBytes;
const MAX_UPLOAD_BODY_BYTES = uploadBodyCap(MAX_FILE_BYTES);
import { serveOptions } from "@/server.ts";

function options() {
  const handled: string[] = [];
  const errors: unknown[] = [];
  const handle = async (request: Request) => {
    handled.push(new URL(request.url).pathname);
    return new Response("handled");
  };
  return {
    handled,
    errors,
    serve: serveOptions(4400, MAX_FILE_BYTES, handle, (error) => errors.push(error)),
  };
}

function post(headers: Record<string, string>): Request {
  return new Request("http://127.0.0.1:4400/_media/api/images", {
    method: "POST",
    headers,
    body: "x",
  });
}

test("the server listens on loopback only, on the given port, without Bun's error page", () => {
  const { serve } = options();
  assert.equal(serve.hostname, "127.0.0.1");
  assert.equal(serve.port, 4400);
  assert.equal(serve.development, false);
});

test("bodies are capped just above one 20 MB file; idle connections outlive Traefik's 90 seconds", () => {
  const { serve } = options();
  assert.equal(serve.maxRequestBodySize, MAX_UPLOAD_BODY_BYTES);
  assert.ok(
    MAX_UPLOAD_BODY_BYTES > MAX_FILE_BYTES && MAX_UPLOAD_BODY_BYTES < MAX_FILE_BYTES * 1.01,
  );
  assert.ok(serve.idleTimeout > 90, String(serve.idleTimeout));
});

test("a declared body over the cap gets 413 without reaching the handler", async () => {
  const { serve, handled } = options();
  const response = await serve.fetch(post({ "content-length": String(MAX_UPLOAD_BODY_BYTES + 1) }));
  assert.equal(response.status, 413);
  assert.deepEqual(handled, []);
  const atLimit = await serve.fetch(post({ "content-length": String(MAX_UPLOAD_BODY_BYTES) }));
  assert.equal(await atLimit.text(), "handled");
});

test("an error that escapes the handler is reported and answered 500 without details", async () => {
  const { serve, errors } = options();
  const failure = new Error("/data/media/prod/media.db is locked");
  const response = serve.error(failure);
  assert.equal(response.status, 500);
  assert.doesNotMatch(await response.text(), /media\.db/);
  assert.deepEqual(errors, [failure]);
});
