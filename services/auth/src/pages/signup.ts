import { pageHref, renderDocument, STATUS_BOX } from "./layout.ts";
import { type Provider, providerButtons } from "./providers.ts";

export type SignupPageOptions = {
  redirect: string;
  nonce: string;
  signupEnabled: boolean;
  providers: readonly Provider[];
};

export function signupPage(options: SignupPageOptions): string {
  const { redirect } = options;
  const loginLink = `<a href="${pageHref("login", redirect)}">Sign in instead</a>`;

  const closed = `<h1>Create an account</h1>
    <div class="notice">
      <p><strong>Sign-up is closed.</strong></p>
      <p>An administrator has turned off new accounts on this site.</p>
    </div>
    <nav class="links">${loginLink}</nav>`;

  const open = `<h1>Create an account</h1>
    ${STATUS_BOX}
    <form method="post">
      <label for="name">Name</label>
      <input id="name" name="name" type="text" autocomplete="name" required autofocus>
      <label for="email">Email</label>
      <input id="email" name="email" type="email" autocomplete="username" required>
      <label for="password">Password</label>
      <input id="password" name="password" type="password" autocomplete="new-password" minlength="8" maxlength="128" required aria-describedby="password-hint">
      <p id="password-hint" class="hint">At least 8 characters.</p>
      <button class="primary" type="submit">Create account</button>
    </form>
    ${providerButtons(options.providers)}
    <nav class="links">${loginLink}</nav>`;

  return renderDocument({
    page: "signup",
    title: "Create an account",
    redirect,
    nonce: options.nonce,
    content: options.signupEnabled ? open : closed,
  });
}
