import { Hono } from "hono";
import type { SessionLookup, SessionUser } from "./accounts/better-auth.ts";
import { hasRole } from "./accounts/roles.ts";
import { isConfiguredHost, type RequestOrigin } from "./origin/hosts.ts";
import type { OriginEnv } from "./origin/middleware.ts";
import { sanitizeRedirect } from "./origin/redirect.ts";
import { ForbiddenPage } from "./pages/forbidden.tsx";
import { type PageEnv, pageMiddleware } from "./pages/layout.tsx";

export type VerifyDecision =
  | { kind: "allow"; user: SessionUser }
  | { kind: "redirect"; location: string }
  | { kind: "forbidden"; reason: "unknown-host" | "missing-role" };

export type VerifyInput = {
  /** Null when the forwarded host is not a configured host. */
  origin: RequestOrigin | null;
  /** `X-Forwarded-Uri`: path and query of the request Traefik is checking. */
  forwardedUri: string | null;
  /** Role from the `role` query parameter. Null accepts any signed-in user. */
  requiredRole: string | null;
  user: SessionUser | null;
};

function pageUrl(origin: RequestOrigin, page: string, forwardedUri: string | null): string {
  const redirect = sanitizeRedirect(forwardedUri);
  return `${origin.origin}/_auth/${page}?redirect=${encodeURIComponent(redirect)}`;
}

export function decideVerify(input: VerifyInput): VerifyDecision {
  const { origin, forwardedUri, requiredRole, user } = input;

  // Without a configured host there is no trustworthy origin to redirect to.
  if (origin === null) {
    return { kind: "forbidden", reason: "unknown-host" };
  }
  if (user === null) {
    return { kind: "redirect", location: pageUrl(origin, "login", forwardedUri) };
  }
  if (requiredRole !== null && !hasRole(user.role, requiredRole)) {
    return { kind: "forbidden", reason: "missing-role" };
  }
  if (user.mustChangePassword) {
    return { kind: "redirect", location: pageUrl(origin, "change-password", forwardedUri) };
  }
  return { kind: "allow", user };
}

export type VerifyRoutesDeps = {
  /**
   * The hosts that this check protects. The preview is not one of them: its accounts must never
   * answer for the agent or the panel, whatever host the forwarded headers name.
   */
  hosts: readonly string[];
  getSessionUser: SessionLookup;
};

/**
 * `GET /_auth/verify`: the answer to Traefik's `forwardAuth` request. Traefik
 * sends it with `GET` whatever the method of the request it checks. A refusal
 * is a page.
 */
export function createVerifyRoutes(deps: VerifyRoutesDeps): Hono<PageEnv & OriginEnv> {
  const app = new Hono<PageEnv & OriginEnv>();
  const protectedOrigin = (origin: RequestOrigin | null) =>
    origin !== null && isConfiguredHost(origin.host, deps.hosts) ? origin : null;

  app.get("/", pageMiddleware, async (c) => {
    const origin = protectedOrigin(c.var.origin);
    const user = origin === null ? null : await deps.getSessionUser(c.req.raw.headers, origin);
    const requiredRole = c.req.query("role") ?? null;
    const forwardedUri = c.req.header("x-forwarded-uri") ?? null;

    const decision = decideVerify({ origin, forwardedUri, requiredRole, user });

    if (decision.kind === "allow") {
      c.header("x-auth-user-id", decision.user.id);
      c.header("x-auth-user-email", decision.user.email);
      c.header("x-auth-user-role", decision.user.role ?? "");
      return c.body(null, 200);
    }
    if (decision.kind === "redirect") {
      return c.redirect(decision.location, 302);
    }

    c.status(403);
    return c.render(<ForbiddenPage reason={decision.reason} />);
  });

  return app;
}
