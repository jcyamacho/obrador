import assert from "node:assert/strict";
import { test } from "bun:test";
import { isSameOrigin, resolveSite } from "./hosts.ts";

const hosts = { app: "app.example.com", preview: "preview.example.com" };

const headers = (values: Record<string, string>) => new Headers(values);

test("the app host uses prod and the preview host dev, compared without port", () => {
  const app = resolveSite(
    headers({ "x-forwarded-host": "App.Example.com:8443", "x-forwarded-proto": "https" }),
    hosts,
  );
  assert.deepEqual(app, { store: "prod", origin: "https://app.example.com:8443" });
  const preview = resolveSite(headers({ "x-forwarded-host": "preview.example.com" }), hosts);
  assert.deepEqual(preview, { store: "dev", origin: "http://preview.example.com" });
});

test("any other host, a missing forwarded host or an odd proto is refused", () => {
  const refused: Record<string, string>[] = [
    { "x-forwarded-host": "agent.example.com" },
    { "x-forwarded-host": "app.example.com.evil.test" },
    { "x-forwarded-host": "app.example.com:x" },
    { "x-forwarded-host": "user@app.example.com" },
    { host: "app.example.com" },
    { "x-forwarded-host": "app.example.com", "x-forwarded-proto": "gopher" },
  ];
  for (const value of refused) {
    assert.equal(resolveSite(headers(value), hosts), null, JSON.stringify(value));
  }
});

test("without a preview host, a request for it is refused", () => {
  const onlyApp = { app: "app.example.com", preview: undefined };
  assert.equal(resolveSite(headers({ "x-forwarded-host": "preview.example.com" }), onlyApp), null);
});

test("same origin needs an equal Origin and, when sent, Sec-Fetch-Site same-origin", () => {
  const site = { store: "prod" as const, origin: "https://app.example.com" };
  assert.equal(isSameOrigin(headers({ origin: "https://app.example.com" }), site), true);
  assert.equal(
    isSameOrigin(
      headers({ origin: "https://app.example.com", "sec-fetch-site": "same-origin" }),
      site,
    ),
    true,
  );
  assert.equal(
    isSameOrigin(
      headers({ origin: "https://app.example.com", "sec-fetch-site": "same-site" }),
      site,
    ),
    false,
  );
  assert.equal(isSameOrigin(headers({ origin: "http://app.example.com" }), site), false);
  assert.equal(isSameOrigin(headers({ origin: "null" }), site), false);
  assert.equal(isSameOrigin(headers({}), site), false);
});
