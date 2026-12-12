import { pageHref, renderDocument, STATUS_BOX } from "./layout.ts";
import { type Provider, providerButtons } from "./providers.ts";

export type LoginPageOptions = {
  redirect: string;
  nonce: string;
  signupEnabled: boolean;
  providers: readonly Provider[];
};

export function loginPage(options: LoginPageOptions): string {
  const { redirect } = options;
  const signupLink = options.signupEnabled
    ? `<a href="${pageHref("signup", redirect)}">Create an account</a>`
    : "";

  const content = `<h1>Sign in</h1>
    ${STATUS_BOX}
    <form method="post">
      <label for="email">Email</label>
      <input id="email" name="email" type="email" autocomplete="username" required autofocus>
      <label for="password">Password</label>
      <input id="password" name="password" type="password" autocomplete="current-password" required>
      <button class="primary" type="submit">Sign in</button>
    </form>
    ${providerButtons(options.providers)}
    <nav class="links">
      <a href="${pageHref("forgot-password", redirect)}">Forgot your password?</a>
      ${signupLink}
    </nav>`;

  return renderDocument({
    page: "login",
    title: "Sign in",
    redirect,
    nonce: options.nonce,
    content,
  });
}
