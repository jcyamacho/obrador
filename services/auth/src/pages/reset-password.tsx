import { Page } from "./layout.tsx";
import { PageLink } from "./page-link.tsx";
import { StatusBox } from "./status-box.tsx";

export type ResetPasswordPageProps = {
  redirect: string;
  /** False when the link has no token or Better Auth reported it as invalid or expired. */
  linkValid: boolean;
};

export function ResetPasswordPage(props: ResetPasswordPageProps) {
  const { redirect } = props;
  const loginLink = (
    <PageLink page="login" redirect={redirect}>
      Back to sign in
    </PageLink>
  );

  const invalid = (
    <>
      <h1>Choose a new password</h1>
      <div class="notice">
        <p>
          <strong>This reset link does not work.</strong>
        </p>
        <p>
          It has expired or was already used.{" "}
          <PageLink page="forgot-password" redirect={redirect}>
            Request a new link
          </PageLink>
          .
        </p>
      </div>
      <nav class="links">{loginLink}</nav>
    </>
  );

  const valid = (
    <>
      <h1>Choose a new password</h1>
      <StatusBox />
      <form method="post">
        <label for="newPassword">New password</label>
        <input
          id="newPassword"
          name="newPassword"
          type="password"
          autocomplete="new-password"
          minlength={8}
          maxlength={128}
          required
          autofocus
          aria-describedby="password-hint"
        />
        <p id="password-hint" class="hint">
          At least 8 characters.
        </p>
        <label for="confirmPassword">New password, again</label>
        <input
          id="confirmPassword"
          name="confirmPassword"
          type="password"
          autocomplete="new-password"
          required
        />
        <button class="primary" type="submit">
          Save password
        </button>
      </form>
      <nav class="links">{loginLink}</nav>
    </>
  );

  return (
    <Page name="reset-password" title="Choose a new password" redirect={redirect}>
      {props.linkValid ? valid : invalid}
    </Page>
  );
}
