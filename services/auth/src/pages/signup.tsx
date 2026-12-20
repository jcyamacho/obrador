import { Page } from "./layout.tsx";
import { PageLink } from "./page-link.tsx";
import { StatusBox } from "./status-box.tsx";
import type { Provider } from "@/accounts/better-auth.ts";
import { ProviderButtons } from "./providers.tsx";

export type SignupPageProps = {
  redirect: string;
  signupEnabled: boolean;
  providers: readonly Provider[];
};

export function SignupPage(props: SignupPageProps) {
  const { redirect } = props;
  const loginLink = (
    <PageLink page="login" redirect={redirect}>
      Sign in instead
    </PageLink>
  );

  const closed = (
    <>
      <h1>Create an account</h1>
      <div class="notice">
        <p>
          <strong>Sign-up is closed.</strong>
        </p>
        <p>An administrator has turned off new accounts on this site.</p>
      </div>
      <nav class="links">{loginLink}</nav>
    </>
  );

  const open = (
    <>
      <h1>Create an account</h1>
      <StatusBox />
      <form method="post">
        <label for="name">Name</label>
        <input id="name" name="name" type="text" autocomplete="name" required autofocus />
        <label for="email">Email</label>
        <input id="email" name="email" type="email" autocomplete="username" required />
        <label for="password">Password</label>
        <input
          id="password"
          name="password"
          type="password"
          autocomplete="new-password"
          minlength={8}
          maxlength={128}
          required
          aria-describedby="password-hint"
        />
        <p id="password-hint" class="hint">
          At least 8 characters.
        </p>
        <button class="primary" type="submit">
          Create account
        </button>
      </form>
      <ProviderButtons providers={props.providers} />
      <nav class="links">{loginLink}</nav>
    </>
  );

  return (
    <Page name="signup" title="Create an account" redirect={redirect}>
      {props.signupEnabled ? open : closed}
    </Page>
  );
}
