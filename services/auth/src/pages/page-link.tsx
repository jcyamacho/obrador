import type { PropsWithChildren } from "hono/jsx";

/** The auth pages that another page can link to. */
export type PageName =
  "login" | "signup" | "forgot-password" | "reset-password" | "change-password";

export type PageLinkProps = PropsWithChildren<{
  page: PageName;
  /** Already sanitized with `sanitizeRedirect`. */
  redirect: string;
}>;

/** A link to another auth page that keeps the redirect target. */
export function PageLink(props: PageLinkProps) {
  const href = `/_auth/${props.page}?redirect=${encodeURIComponent(props.redirect)}`;
  return <a href={href}>{props.children}</a>;
}
