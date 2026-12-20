import { Page } from "./layout.tsx";
import { PageLink } from "./page-link.tsx";
import { StatusBox } from "./status-box.tsx";

export type ForgotPasswordPageProps = {
  redirect: string;
  /** False when the installation has no SMTP server configured. */
  recoveryEnabled: boolean;
};

export function ForgotPasswordPage(props: ForgotPasswordPageProps) {
  const { redirect } = props;
  const loginLink = (
    <PageLink page="login" redirect={redirect}>
      Back to sign in
    </PageLink>
  );

  const unavailable = (
    <>
      <h1>Reset your password</h1>
      <div class="notice">
        <p>
          <strong>Password recovery is not available.</strong>
        </p>
        <p>
          This installation cannot send email, so it cannot send you a reset link. Ask an
          administrator to set a new password for you.
        </p>
      </div>
      <nav class="links">{loginLink}</nav>
    </>
  );

  const available = (
    <>
      <h1>Reset your password</h1>
      <StatusBox />
      <form method="post">
        <p>Enter your email address and we will send you a link to choose a new password.</p>
        <label for="email">Email</label>
        <input id="email" name="email" type="email" autocomplete="username" required autofocus />
        <button class="primary" type="submit">
          Send reset link
        </button>
      </form>
      <nav class="links">{loginLink}</nav>
    </>
  );

  return (
    <Page name="forgot-password" title="Reset your password" redirect={redirect}>
      {props.recoveryEnabled ? available : unavailable}
    </Page>
  );
}
