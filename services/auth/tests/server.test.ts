import assert from "node:assert/strict";
import { test } from "bun:test";
import { mkdtemp, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { serveOnPrivateSocket, serveOptions } from "@/server.ts";

function options() {
  const errors: unknown[] = [];
  const handle = async () => new Response("handled");
  return { errors, serve: serveOptions(handle, (error) => errors.push(error)) };
}

test("the server listens on loopback port 4100 only, without Bun's error page", () => {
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

test("only the user of the server can open the private socket, also after a crash", async () => {
  const directory = await mkdtemp(join(tmpdir(), "obrador-auth-"));
  const path = join(directory, "auth", "auth.sock");
  const handle = () => new Response("handled");
  const modeOf = async (file: string) => ((await stat(file)).mode & 0o777).toString(8);

  try {
    // The first server stays open, so its socket file is still there for the second one.
    const first = serveOnPrivateSocket(path, handle);
    const second = serveOnPrivateSocket(path, handle);

    assert.equal(await modeOf(join(directory, "auth")), "700");
    assert.equal(await modeOf(path), "600");
    const response = await fetch("http://auth.internal/", { unix: path });
    assert.equal(await response.text(), "handled");
    await first.stop(true);
    await second.stop(true);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
