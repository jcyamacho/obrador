import assert from "node:assert/strict";
import { test } from "bun:test";
import { resolveOrigin } from "@/origin/hosts.ts";

const hosts = ["app.example.com", "agent.example.com"];

function origin(headers: Record<string, string>) {
  return resolveOrigin(new Headers(headers), hosts);
}

test("the origin comes from the forwarded headers, not from Host", () => {
  const result = origin({
    host: "127.0.0.1:4100",
    "x-forwarded-host": "agent.example.com",
    "x-forwarded-proto": "https",
  });
  assert.deepEqual(result, {
    proto: "https",
    host: "agent.example.com",
    origin: "https://agent.example.com",
  });
});

test("without X-Forwarded-Proto the request is plain HTTP", () => {
  assert.equal(origin({ host: "app.example.com" })?.origin, "http://app.example.com");
});

test("a port is kept in the origin and ignored when matching the host", () => {
  const result = origin({ "x-forwarded-host": "App.Example.com:8080" });
  assert.equal(result?.origin, "http://app.example.com:8080");
});

test("WebSocket upgrades map to the scheme of the page", () => {
  const headers = { "x-forwarded-host": "agent.example.com" };
  assert.equal(origin({ ...headers, "x-forwarded-proto": "ws" })?.proto, "http");
  assert.equal(origin({ ...headers, "x-forwarded-proto": "wss" })?.proto, "https");
});

test("a host that is not configured has no origin", () => {
  const rejected = [
    "evil.example",
    "app.example.com.evil.example",
    "evil-app.example.com",
    "app.example.com@evil.example",
    "app.example.com/evil",
    "app.example.com, evil.example",
    "",
  ];
  for (const host of rejected) {
    assert.equal(origin({ "x-forwarded-host": host }), null, host);
  }
});

test("an unknown forwarded scheme is rejected", () => {
  const headers = { "x-forwarded-host": "app.example.com" };
  assert.equal(origin({ ...headers, "x-forwarded-proto": "javascript" }), null);
  assert.equal(origin({ ...headers, "x-forwarded-proto": "https,http" }), null);
});

test("a request without any host header has no origin", () => {
  assert.equal(origin({}), null);
});
