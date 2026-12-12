import { type RequestOrigin, resolveOrigin } from "./hosts.ts";
import { forbiddenPage } from "./pages/forbidden.ts";
import { htmlResponse } from "./pages/layout.ts";
import { sanitizeRedirect } from "./redirect.ts";
import { hasRole } from "./roles.ts";

export type SessionUser = {
  id: string;
  email: string;
  role: string | null;
  mustChangePassword: boolean;
};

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

export type VerifyDeps = {
  hosts: readonly string[];
  getSessionUser: (headers: Headers, origin: RequestOrigin) => Promise<SessionUser | null>;
  newNonce: () => string;
};

const NO_STORE = { "cache-control": "no-store" };

/** `GET /_auth/verify`: the answer to Traefik's `forwardAuth` request. */
export async function handleVerify(request: Request, deps: VerifyDeps): Promise<Response> {
  const origin = resolveOrigin(request.headers, deps.hosts);
  const user = origin === null ? null : await deps.getSessionUser(request.headers, origin);
  const requiredRole = new URL(request.url).searchParams.get("role");
  const forwardedUri = request.headers.get("x-forwarded-uri");

  const decision = decideVerify({ origin, forwardedUri, requiredRole, user });

  if (decision.kind === "allow") {
    return new Response(null, {
      status: 200,
      headers: {
        ...NO_STORE,
        "x-auth-user-id": decision.user.id,
        "x-auth-user-email": decision.user.email,
        "x-auth-user-role": decision.user.role ?? "",
      },
    });
  }
  if (decision.kind === "redirect") {
    return new Response(null, {
      status: 302,
      headers: { ...NO_STORE, location: decision.location },
    });
  }

  const nonce = deps.newNonce();
  const html = forbiddenPage({ reason: decision.reason, nonce });
  return htmlResponse(html, nonce, 403);
}
