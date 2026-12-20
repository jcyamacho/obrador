import { FALLBACK_REDIRECT } from "@/origin/redirect.ts";
import { Page } from "./layout.tsx";

export type ForbiddenPageProps = {
  reason: "unknown-host" | "missing-role";
};

const MESSAGES: Record<ForbiddenPageProps["reason"], string> = {
  "missing-role":
    "Your account does not have access to this page. Ask an administrator, or sign in with another account.",
  "unknown-host": "This host name is not configured for this installation.",
};

export function ForbiddenPage(props: ForbiddenPageProps) {
  return (
    <Page name="forbidden" title="Access denied" redirect={FALLBACK_REDIRECT}>
      <div class="denied">
        <h1>Access denied</h1>
        <p>{MESSAGES[props.reason]}</p>
      </div>
      {props.reason === "missing-role" && (
        <nav class="links">
          <a href="/_auth/login">Sign in with another account</a>
        </nav>
      )}
    </Page>
  );
}
