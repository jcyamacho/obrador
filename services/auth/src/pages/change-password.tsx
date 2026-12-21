import { FALLBACK_REDIRECT } from "@/origin/redirect.ts";
import { Page } from "./layout.tsx";
import { PageLink } from "./page-link.tsx";
import { StatusBox } from "./status-box.tsx";

const PANEL_PATH = "/_obrador/";

export type PasswordChangeContext = {
  /** Already sanitized with `sanitizeRedirect`. */
  redirect: string;
  /** The signed-in user still has the initial password. */
  initialChange: boolean;
  isAdmin: boolean;
  onAgentHost: boolean;
};

/**
 * Where the change-password page goes after a successful change. The bootstrap
 * admin who lands on the agent host with no particular target is sent to the
 * deployer panel and its "Getting started" guide, not to the agent's own
 * pairing screen. Any specific target, user or host keeps `redirect`.
 */
export function afterPasswordChange(context: PasswordChangeContext): string {
  const firstRun = context.initialChange && context.isAdmin && context.onAgentHost;
  return firstRun && context.redirect === FALLBACK_REDIRECT ? PANEL_PATH : context.redirect;
}

export type ChangePasswordPageProps = {
  redirect: string;
  /** True when the signed-in user still has the initial password. */
  required: boolean;
};

export function ChangePasswordPage(props: ChangePasswordPageProps) {
  const { redirect } = props;

  return (
    <Page name="change-password" title="Change your password" redirect={redirect}>
      {props.required && <div class="banner">Change the initial password to continue.</div>}
      <h1>Change your password</h1>
      <StatusBox />
      <form method="post">
        <label for="currentPassword">Current password</label>
        <input
          id="currentPassword"
          name="currentPassword"
          type="password"
          autocomplete="current-password"
          required
          autofocus
        />
        <label for="newPassword">New password</label>
        <input
          id="newPassword"
          name="newPassword"
          type="password"
          autocomplete="new-password"
          minlength={8}
          maxlength={128}
          required
          aria-describedby="password-hint"
        />
        <p id="password-hint" class="hint">
          At least 8 characters, and different from the current one.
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
          Change password
        </button>
      </form>
      <nav class="links">
        <PageLink page="login" redirect={redirect}>
          Sign in with another account
        </PageLink>
      </nav>
    </Page>
  );
}
