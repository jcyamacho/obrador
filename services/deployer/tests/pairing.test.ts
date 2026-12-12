import assert from "node:assert/strict";
import { test } from "bun:test";
import { parsePairingOutput } from "../src/t3/pairing.ts";

const base = "https://agent.example.com";

test("a link in any string field of the JSON is used", () => {
  const output = JSON.stringify({ pairing: { id: 1, url: `${base}/pair#token=abc` } });

  assert.deepEqual(parsePairingOutput(output, base), {
    kind: "link",
    url: `${base}/pair#token=abc`,
  });
});

test("without a link, a token field builds one on the agent host", () => {
  const output = JSON.stringify({ data: { token: "t0k/en+1" }, expiresIn: 300 });

  assert.deepEqual(parsePairingOutput(output, base), {
    kind: "link",
    url: `${base}/pair#token=t0k%2Fen%2B1`,
  });
});

test("a link printed as plain text is found", () => {
  const output = `Pairing created.\nOpen ${base}/pair#token=xyz to continue.\n`;

  assert.deepEqual(parsePairingOutput(output, base), {
    kind: "link",
    url: `${base}/pair#token=xyz`,
  });
});

test("output without a link or token is returned as it is", () => {
  assert.deepEqual(parsePairingOutput('{"ok":true}\n', base), {
    kind: "raw",
    output: '{"ok":true}',
  });
  assert.deepEqual(parsePairingOutput("error: not logged in", base), {
    kind: "raw",
    output: "error: not logged in",
  });
});

test("a link to another origin is never offered as a link", () => {
  const foreign = JSON.stringify({ url: "https://evil.example/pair#token=abc" });
  const script = JSON.stringify({ url: "javascript:alert(1)//pair#token=abc" });

  assert.equal(parsePairingOutput(foreign, base).kind, "raw");
  assert.equal(parsePairingOutput(script, base).kind, "raw");
});
