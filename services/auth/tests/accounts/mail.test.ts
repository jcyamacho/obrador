import assert from "node:assert/strict";
import { test } from "bun:test";
import { createMailer, resetPasswordMessage, verifyEmailMessage } from "@/accounts/mail.ts";

test("each message goes to the user and carries its link", () => {
  const reset = resetPasswordMessage("ada@example.com", "https://app.example.com/reset?token=abc");
  assert.equal(reset.to, "ada@example.com");
  assert.match(reset.text, /https:\/\/app\.example\.com\/reset\?token=abc/);

  const verify = verifyEmailMessage("ada@example.com", "https://app.example.com/verify?token=xyz");
  assert.equal(verify.to, "ada@example.com");
  assert.match(verify.text, /https:\/\/app\.example\.com\/verify\?token=xyz/);
  assert.notEqual(verify.subject, reset.subject);
});

test("a delivery that cannot reach the SMTP server rejects instead of throwing later", async () => {
  // Nothing listens on port 1. The server sends mail in the background and
  // relies on this rejection to log the failure.
  const mailer = createMailer({
    smtpUrl: "smtp://127.0.0.1:1",
    from: "Obrador <auth@example.com>",
  });
  const message = resetPasswordMessage("ada@example.com", "https://app.example.com/reset");
  await assert.rejects(mailer.send(message), (error: unknown) => {
    return error instanceof Error && "code" in error && typeof error.code === "string";
  });
});
