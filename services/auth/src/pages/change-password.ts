import { pageHref, renderDocument, STATUS_BOX } from "./layout.ts";

export type ChangePasswordPageOptions = {
  redirect: string;
  nonce: string;
  /** True when the signed-in user still has the initial password. */
  required: boolean;
};

export function changePasswordPage(options: ChangePasswordPageOptions): string {
  const { redirect } = options;
  const banner = options.required
    ? `<div class="banner">Change the initial password to continue.</div>`
    : "";

  const content = `${banner}<h1>Change your password</h1>
    ${STATUS_BOX}
    <form method="post">
      <label for="currentPassword">Current password</label>
      <input id="currentPassword" name="currentPassword" type="password" autocomplete="current-password" required autofocus>
      <label for="newPassword">New password</label>
      <input id="newPassword" name="newPassword" type="password" autocomplete="new-password" minlength="8" maxlength="128" required aria-describedby="password-hint">
      <p id="password-hint" class="hint">At least 8 characters, and different from the current one.</p>
      <button class="primary" type="submit">Change password</button>
    </form>
    <nav class="links"><a href="${pageHref("login", redirect)}">Sign in with another account</a></nav>`;

  return renderDocument({
    page: "change-password",
    title: "Change your password",
    redirect,
    nonce: options.nonce,
    content,
  });
}
