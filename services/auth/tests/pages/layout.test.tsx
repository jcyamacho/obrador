import assert from "node:assert/strict";
import { test } from "bun:test";
import { Page } from "@/pages/layout.tsx";
import { markup, render } from "./render.ts";

test("a redirect with markup in it cannot break out of an attribute", async () => {
  const redirect = `/app?q="><script>alert(1)</script>'`;
  const html = await markup(
    <Page name="login" title="Sign in" redirect={redirect}>
      <p>content</p>
    </Page>,
  );
  assert.doesNotMatch(html, /<script/);
  assert.doesNotMatch(html, /q=">/);
  assert.match(html, /data-redirect="\/app\?q=&quot;&gt;&lt;script&gt;/);
});

test("the page is a whole document whose inline assets cannot close early", async () => {
  const response = await render(
    <Page name="login" title="Sign in" redirect="/">
      <p>content</p>
    </Page>,
  );
  const html = await response.text();
  assert.ok(html.startsWith("<!doctype html>"));
  assert.match(html, /<title>Sign in<\/title>/);
  assert.match(html, /<body data-page="login" data-redirect="\/">/);
  assert.match(html, /<main class="card"><p>content<\/p>/);
  assert.match(html, /<style nonce="[^"]+">[^<]*\.card \{/);
  assert.match(html, /<script nonce="[^"]+">[^]*document\.body\.dataset\.page/);
  assert.equal(html.match(/<\/script>/g)?.length, 1);
  assert.equal(html.match(/<\/style>/g)?.length, 1);
});

test("the inline style and script carry the nonce that the policy allows", async () => {
  const response = await render(
    <Page name="login" title="Sign in" redirect="/">
      <p>content</p>
    </Page>,
  );
  const csp = response.headers.get("content-security-policy") ?? "";
  const nonce = /script-src 'nonce-([^']+)'/.exec(csp)?.[1];
  assert.ok(nonce, csp);
  assert.match(csp, /default-src 'none'/);
  assert.doesNotMatch(csp, /unsafe-inline/);
  assert.equal(response.headers.get("referrer-policy"), "same-origin");

  const html = await response.text();
  assert.ok(html.includes(`<script nonce="${nonce}">`));
  assert.ok(html.includes(`<style nonce="${nonce}">`));
});

test("the page carries its icon inline and the policy allows it", async () => {
  const response = await render(
    <Page name="login" title="Sign in" redirect="/">
      <p>content</p>
    </Page>,
  );
  assert.match(response.headers.get("content-security-policy") ?? "", /img-src data:(;|$)/);
  assert.match(await response.text(), /<link rel="icon"[^>]* href="data:image\/svg\+xml,/);
});
