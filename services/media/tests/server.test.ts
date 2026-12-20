import assert from "node:assert/strict";
import { test } from "bun:test";
import { DEFAULT_LIMITS, uploadBodyCap } from "@/limits.ts";

const MAX_FILE_BYTES = DEFAULT_LIMITS.maxFileBytes;
const MAX_UPLOAD_BODY_BYTES = uploadBodyCap(MAX_FILE_BYTES);
import { serveOptions } from "@/server.ts";

function options() {
  return serveOptions(4400, MAX_FILE_BYTES, async () => new Response("handled"));
}

test("the server listens on loopback only, on the given port, without Bun's error page", () => {
  const serve = options();
  assert.equal(serve.hostname, "127.0.0.1");
  assert.equal(serve.port, 4400);
  assert.equal(serve.development, false);
});

test("bodies are capped just above one 20 MB file; idle connections outlive Traefik's 90 seconds", () => {
  const serve = options();
  assert.equal(serve.maxRequestBodySize, MAX_UPLOAD_BODY_BYTES);
  assert.ok(
    MAX_UPLOAD_BODY_BYTES > MAX_FILE_BYTES && MAX_UPLOAD_BODY_BYTES < MAX_FILE_BYTES * 1.01,
  );
  assert.ok(serve.idleTimeout > 90, String(serve.idleTimeout));
});
