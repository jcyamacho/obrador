import { FALLBACK_REDIRECT } from "@/origin/redirect.ts";
import { Page } from "./layout.tsx";
import { PageLink } from "./page-link.tsx";

export type ForbiddenPageProps = {
  reason: "unknown-host" | "missing-role";
  /** Where a sign-in with another account leads. Already sanitized with `sanitizeRedirect`. */
  redirect?: string;
};

const MESSAGES: Record<ForbiddenPageProps["reason"], string> = {
  "missing-role":
    "Your account does not have access to this page. Ask an administrator, or sign in with another account.",
  "unknown-host": "This host name is not configured for this installation.",
};

export function ForbiddenPage(props: ForbiddenPageProps) {
  const { redirect = FALLBACK_REDIRECT } = props;

  return (
    <Page name="forbidden" title="Access denied" redirect={redirect}>
      <div class="denied">
        <h1>Access denied</h1>
        <p>{MESSAGES[props.reason]}</p>
      </div>
      {props.reason === "missing-role" && (
        <nav class="links">
          <PageLink page="login" redirect={redirect}>
            Sign in with another account
          </PageLink>
        </nav>
      )}
    </Page>
  );
}
