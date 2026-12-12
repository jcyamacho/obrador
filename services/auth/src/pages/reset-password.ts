import { pageHref, renderDocument, STATUS_BOX } from "./layout.ts";

export type ResetPasswordPageOptions = {
  redirect: string;
  nonce: string;
  /** False when the link has no token or Better Auth reported it as invalid or expired. */
  linkValid: boolean;
};

export function resetPasswordPage(options: ResetPasswordPageOptions): string {
  const { redirect } = options;
  const loginLink = `<a href="${pageHref("login", redirect)}">Back to sign in</a>`;

  const invalid = `<h1>Choose a new password</h1>
    <div class="notice">
      <p><strong>This reset link does not work.</strong></p>
      <p>It has expired or was already used. <a href="${pageHref("forgot-password", redirect)}">Request a new link</a>.</p>
    </div>
    <nav class="links">${loginLink}</nav>`;

  const valid = `<h1>Choose a new password</h1>
    ${STATUS_BOX}
    <form method="post">
      <label for="newPassword">New password</label>
      <input id="newPassword" name="newPassword" type="password" autocomplete="new-password" minlength="8" maxlength="128" required autofocus aria-describedby="password-hint">
      <p id="password-hint" class="hint">At least 8 characters.</p>
      <button class="primary" type="submit">Save password</button>
    </form>
    <nav class="links">${loginLink}</nav>`;

  return renderDocument({
    page: "reset-password",
    title: "Choose a new password",
    redirect,
    nonce: options.nonce,
    content: options.linkValid ? valid : invalid,
  });
}
