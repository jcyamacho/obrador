import { pageHref, renderDocument, STATUS_BOX } from "./layout.ts";

export type ForgotPasswordPageOptions = {
  redirect: string;
  nonce: string;
  /** False when the installation has no SMTP server configured. */
  recoveryEnabled: boolean;
};

export function forgotPasswordPage(options: ForgotPasswordPageOptions): string {
  const { redirect } = options;
  const loginLink = `<a href="${pageHref("login", redirect)}">Back to sign in</a>`;

  const unavailable = `<h1>Reset your password</h1>
    <div class="notice">
      <p><strong>Password recovery is not available.</strong></p>
      <p>This installation cannot send email, so it cannot send you a reset link. Ask an administrator to set a new password for you.</p>
    </div>
    <nav class="links">${loginLink}</nav>`;

  const available = `<h1>Reset your password</h1>
    ${STATUS_BOX}
    <form method="post">
      <p>Enter your email address and we will send you a link to choose a new password.</p>
      <label for="email">Email</label>
      <input id="email" name="email" type="email" autocomplete="username" required autofocus>
      <button class="primary" type="submit">Send reset link</button>
    </form>
    <nav class="links">${loginLink}</nav>`;

  return renderDocument({
    page: "forgot-password",
    title: "Reset your password",
    redirect,
    nonce: options.nonce,
    content: options.recoveryEnabled ? available : unavailable,
  });
}
