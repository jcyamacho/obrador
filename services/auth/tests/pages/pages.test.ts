import assert from "node:assert/strict";
import { test } from "bun:test";
import { changePasswordPage } from "@/pages/change-password.ts";
import { forgotPasswordPage } from "@/pages/forgot-password.ts";
import { escapeHtml, htmlResponse } from "@/pages/layout.ts";
import { loginPage } from "@/pages/login.ts";
import { resetPasswordPage } from "@/pages/reset-password.ts";
import { signupPage } from "@/pages/signup.ts";

const nonce = "test-nonce";

// Everything outside the inline style and script, where user input can land.
function markup(html: string): string {
  return html
    .replace(/<style[^>]*>[\s\S]*?<\/style>/, "")
    .replace(/<script[^>]*>[\s\S]*?<\/script>/, "");
}

test("escapeHtml neutralizes every character that can leave text or an attribute", () => {
  assert.equal(
    escapeHtml(`<a href="x" title='y'>&</a>`),
    "&lt;a href=&quot;x&quot; title=&#39;y&#39;&gt;&amp;&lt;/a&gt;",
  );
});

test("a redirect with markup in it cannot break out of an attribute", () => {
  const redirect = `/app?q="><script>alert(1)</script>'`;
  const pages = [
    loginPage({ redirect, nonce, signupEnabled: true, providers: ["github"] }),
    signupPage({ redirect, nonce, signupEnabled: true, providers: [] }),
    forgotPasswordPage({ redirect, nonce, recoveryEnabled: true }),
    resetPasswordPage({ redirect, nonce, linkValid: true }),
    changePasswordPage({ redirect, nonce, required: true }),
  ];
  for (const html of pages) {
    const body = markup(html);
    assert.doesNotMatch(body, /<script/);
    assert.doesNotMatch(body, /q=">/);
    assert.match(body, /data-redirect="\/app\?q=&quot;&gt;&lt;script&gt;/);
  }
});

test("the inline assets cannot close their own element early", async () => {
  const html = loginPage({ redirect: "/", nonce, signupEnabled: true, providers: [] });
  assert.equal(html.match(/<\/script>/g)?.length, 1);
  assert.equal(html.match(/<\/style>/g)?.length, 1);
});

test("without SMTP the forgot-password page says so and offers no form", () => {
  const html = markup(forgotPasswordPage({ redirect: "/", nonce, recoveryEnabled: false }));
  assert.match(html, /Password recovery is not available/);
  assert.match(html, /cannot send email/);
  assert.match(html, /class="notice"/);
  assert.doesNotMatch(html, /<form|<input/);
});

test("with SMTP the forgot-password page has the email form", () => {
  const html = markup(forgotPasswordPage({ redirect: "/", nonce, recoveryEnabled: true }));
  assert.match(html, /<form/);
  assert.doesNotMatch(html, /class="notice"/);
});

test("a closed sign-up shows a notice and no form, and the login page drops the link to it", () => {
  const signup = markup(
    signupPage({ redirect: "/", nonce, signupEnabled: false, providers: ["google"] }),
  );
  assert.match(signup, /Sign-up is closed/);
  assert.doesNotMatch(signup, /<form|<input|data-provider/);

  const login = markup(loginPage({ redirect: "/", nonce, signupEnabled: false, providers: [] }));
  assert.doesNotMatch(login, /\/_auth\/signup/);
});

test("only the configured social providers get a button", () => {
  const none = markup(loginPage({ redirect: "/", nonce, signupEnabled: true, providers: [] }));
  assert.doesNotMatch(none, /data-provider/);

  const github = markup(
    loginPage({ redirect: "/", nonce, signupEnabled: true, providers: ["github"] }),
  );
  assert.match(github, /data-provider="github"/);
  assert.doesNotMatch(github, /data-provider="google"/);
});

test("an invalid reset link shows a notice instead of the password form", () => {
  const html = markup(resetPasswordPage({ redirect: "/", nonce, linkValid: false }));
  assert.match(html, /This reset link does not work/);
  assert.doesNotMatch(html, /<form|<input/);
});

test("the forced password change is announced by a banner", () => {
  const forced = markup(changePasswordPage({ redirect: "/", nonce, required: true }));
  const voluntary = markup(changePasswordPage({ redirect: "/", nonce, required: false }));
  assert.match(forced, /class="banner"/);
  assert.doesNotMatch(voluntary, /class="banner"/);
});

test("a page response only allows inline code that carries its nonce", () => {
  const response = htmlResponse("<p>x</p>", "abc123");
  const csp = response.headers.get("content-security-policy") ?? "";
  assert.match(csp, /default-src 'none'/);
  assert.match(csp, /script-src 'nonce-abc123'/);
  assert.doesNotMatch(csp, /unsafe-inline/);
  assert.equal(response.headers.get("cache-control"), "no-store");
});
