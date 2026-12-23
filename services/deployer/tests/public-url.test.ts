import assert from "node:assert/strict";
import { test } from "bun:test";
import { publicUrl } from "@/public-url.ts";

test("a page has an https address, except on localhost names", () => {
  assert.equal(publicUrl("agent.example.com", "/a"), "https://agent.example.com/a");
  assert.equal(publicUrl("agent.example.com:8443", "/a"), "https://agent.example.com:8443/a");
  assert.equal(publicUrl("agent.localhost:8080", "/a"), "http://agent.localhost:8080/a");
  assert.equal(publicUrl("localhost", "/a"), "http://localhost/a");
  assert.equal(publicUrl("notlocalhost", "/a"), "https://notlocalhost/a");
});
