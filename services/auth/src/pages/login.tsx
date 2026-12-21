import { Page } from "./layout.tsx";
import { PageLink } from "./page-link.tsx";
import { StatusBox } from "./status-box.tsx";
import type { Provider } from "@/accounts/better-auth.ts";
import { ProviderButtons } from "./providers.tsx";

export type LoginPageProps = {
  redirect: string;
  signupEnabled: boolean;
  /** False when the auth server cannot send reset emails, so the page offers no recovery. */
  recoveryEnabled: boolean;
  providers: readonly Provider[];
};

export function LoginPage(props: LoginPageProps) {
  const { redirect } = props;

  return (
    <Page name="login" title="Sign in" redirect={redirect}>
      <h1>Sign in</h1>
      <StatusBox />
      <form method="post">
        <label for="email">Email</label>
        <input id="email" name="email" type="email" autocomplete="username" required autofocus />
        <label for="password">Password</label>
        <input
          id="password"
          name="password"
          type="password"
          autocomplete="current-password"
          required
        />
        <button class="primary" type="submit">
          Sign in
        </button>
      </form>
      <ProviderButtons providers={props.providers} />
      <nav class="links">
        {props.recoveryEnabled && (
          <PageLink page="forgot-password" redirect={redirect}>
            Forgot your password?
          </PageLink>
        )}
        {props.signupEnabled && (
          <PageLink page="signup" redirect={redirect}>
            Create an account
          </PageLink>
        )}
      </nav>
    </Page>
  );
}
