import assert from "node:assert/strict";
import { test } from "bun:test";
import { ChangePasswordPage } from "@/pages/change-password.tsx";
import { ForgotPasswordPage } from "@/pages/forgot-password.tsx";
import { LoginPage } from "@/pages/login.tsx";
import { ResetPasswordPage } from "@/pages/reset-password.tsx";
import { SignupPage } from "@/pages/signup.tsx";
import { markup } from "./render.ts";

test("links to other pages carry the redirect target encoded", async () => {
  const html = await markup(
    <LoginPage redirect={`/app?q="><x>`} signupEnabled={true} providers={[]} />,
  );
  assert.match(html, /href="\/_auth\/forgot-password\?redirect=%2Fapp%3Fq%3D%22%3E%3Cx%3E"/);
  assert.doesNotMatch(html, /<x>/);
});

test("without SMTP the forgot-password page says so and offers no form", async () => {
  const html = await markup(<ForgotPasswordPage redirect="/" recoveryEnabled={false} />);
  assert.match(html, /Password recovery is not available/);
  assert.match(html, /cannot send email/);
  assert.match(html, /class="notice"/);
  assert.doesNotMatch(html, /<form|<input/);
});

test("with SMTP the forgot-password page has the email form", async () => {
  const html = await markup(<ForgotPasswordPage redirect="/" recoveryEnabled={true} />);
  assert.match(html, /<form/);
  assert.doesNotMatch(html, /class="notice"/);
});

test("a closed sign-up shows a notice and no form, and the login page drops the link to it", async () => {
  const signup = await markup(
    <SignupPage redirect="/" signupEnabled={false} providers={["google"]} />,
  );
  assert.match(signup, /Sign-up is closed/);
  assert.doesNotMatch(signup, /<form|<input|data-provider/);

  const login = await markup(<LoginPage redirect="/" signupEnabled={false} providers={[]} />);
  assert.doesNotMatch(login, /\/_auth\/signup/);
});

test("only the configured social providers get a button", async () => {
  const none = await markup(<LoginPage redirect="/" signupEnabled={true} providers={[]} />);
  assert.doesNotMatch(none, /data-provider/);

  const github = await markup(
    <LoginPage redirect="/" signupEnabled={true} providers={["github"]} />,
  );
  assert.match(github, /data-provider="github"/);
  assert.doesNotMatch(github, /data-provider="google"/);
});

test("an invalid reset link shows a notice instead of the password form", async () => {
  const html = await markup(<ResetPasswordPage redirect="/" linkValid={false} />);
  assert.match(html, /This reset link does not work/);
  assert.doesNotMatch(html, /<form|<input/);
});

test("each page carries its own title and form name", async () => {
  const html = await markup(<ResetPasswordPage redirect="/" linkValid={true} />);
  assert.match(html, /<title>Choose a new password<\/title>/);
  assert.match(html, /data-page="reset-password"/);
});

test("the forced password change is announced by a banner", async () => {
  const forced = await markup(<ChangePasswordPage redirect="/" required={true} />);
  const voluntary = await markup(<ChangePasswordPage redirect="/" required={false} />);
  assert.match(forced, /class="banner"/);
  assert.doesNotMatch(voluntary, /class="banner"/);
});
