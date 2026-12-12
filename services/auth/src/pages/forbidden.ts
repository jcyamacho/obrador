import { renderDocument } from "./layout.ts";

export type ForbiddenPageOptions = {
  reason: "unknown-host" | "missing-role";
  nonce: string;
};

const MESSAGES: Record<ForbiddenPageOptions["reason"], string> = {
  "missing-role":
    "Your account does not have access to this page. Ask an administrator, or sign in with another account.",
  "unknown-host": "This host name is not configured for this installation.",
};

export function forbiddenPage(options: ForbiddenPageOptions): string {
  const loginLink =
    options.reason === "missing-role"
      ? `<nav class="links"><a href="/_auth/login">Sign in with another account</a></nav>`
      : "";

  const content = `<div class="denied">
      <h1>Access denied</h1>
      <p>${MESSAGES[options.reason]}</p>
    </div>
    ${loginLink}`;

  return renderDocument({
    page: "forbidden",
    title: "Access denied",
    redirect: "/",
    nonce: options.nonce,
    content,
  });
}
