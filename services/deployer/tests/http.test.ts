import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import type { IncomingMessage, ServerResponse } from "node:http";
import { Readable } from "node:stream";
import { test } from "bun:test";
import { toNodeListener } from "../src/http.ts";

type Sent = { status: number; body: string };

function exchange(
  listener: ReturnType<typeof toNodeListener>,
  incoming: { method: string; url: string; headers: Record<string, string>; body?: string },
): Promise<Sent> {
  const request = Object.assign(
    Readable.from(incoming.body === undefined ? [] : [Buffer.from(incoming.body)]),
    {
      method: incoming.method,
      url: incoming.url,
      headers: incoming.headers,
    },
  );

  return new Promise((resolve) => {
    const chunks: string[] = [];
    let status = 0;
    const response = Object.assign(new EventEmitter(), {
      headersSent: false,
      destroyed: false,
      writeHead(code: number) {
        status = code;
        response.headersSent = true;
        return response;
      },
      write(chunk: Uint8Array | string) {
        chunks.push(Buffer.from(chunk).toString("utf8"));
        return true;
      },
      end(chunk?: string) {
        if (chunk !== undefined) chunks.push(chunk);
        resolve({ status, body: chunks.join("") });
      },
    });
    listener(request as unknown as IncomingMessage, response as unknown as ServerResponse);
  });
}

const echo = toNodeListener(async (request) => {
  const url = new URL(request.url);
  const body = request.method === "POST" ? await request.text() : "";
  return new Response(`${request.method} ${url.pathname}${url.search} ${body}`);
});

test("method, path, query and body reach the handler", async () => {
  const sent = await exchange(echo, {
    method: "POST",
    url: "/v1/rollback?x=1",
    headers: { host: "localhost" },
    body: '{"release":"seed"}',
  });

  assert.deepEqual(sent, { status: 200, body: 'POST /v1/rollback?x=1 {"release":"seed"}' });
});

test("a hostile Host header or request target cannot crash the server or change the path", async () => {
  const badHost = await exchange(echo, {
    method: "GET",
    url: "/v1/status",
    headers: { host: "]:x y" },
  });
  const doubleSlash = await exchange(echo, {
    method: "GET",
    url: "//evil.example/_obrador/env",
    headers: { host: "localhost" },
  });

  assert.equal(badHost.body, "GET /v1/status ");
  assert.equal(doubleSlash.body, "GET /evil.example/_obrador/env ");
});

test("a body over the limit is refused", async () => {
  const declared = await exchange(echo, {
    method: "POST",
    url: "/v1/rollback",
    headers: { "content-length": String(50 * 1024 * 1024) },
  });
  const streamed = await exchange(echo, {
    method: "POST",
    url: "/v1/rollback",
    headers: {},
    body: "x".repeat(2 * 1024 * 1024),
  });

  assert.equal(declared.status, 413);
  assert.equal(streamed.status, 500);
});

test("a handler that throws becomes a 500 without details", async () => {
  const failing = toNodeListener(async () => {
    throw new Error("secret detail");
  });

  const sent = await exchange(failing, { method: "GET", url: "/", headers: {} });

  assert.equal(sent.status, 500);
  assert.equal(sent.body.includes("secret detail"), false);
});
