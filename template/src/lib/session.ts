import { z } from "zod";

export type Role = "admin" | "user";

export interface SessionUser {
  id: string;
  email: string;
  name: string;
  role: string;
  mustChangePassword: boolean;
}

export interface Session {
  user: SessionUser;
  /** The user's photo in the media service. It comes from `profiles`, not from the auth server. */
  avatarImageId: string | null;
}

const sessionResponseSchema = z
  .object({
    user: z.object({
      id: z.string().min(1),
      email: z.string(),
      name: z.string(),
      role: z.string().nullish(),
      mustChangePassword: z.boolean().nullish(),
    }),
  })
  .nullable();

/**
 * Reads the auth server's answer to a session lookup. It keeps only the fields the app uses, so
 * the session token never reaches route data or the browser.
 */
export function parseSession(body: unknown): Session | null {
  const parsed = sessionResponseSchema.parse(body);

  if (!parsed) {
    return null;
  }

  const { id, email, name, role, mustChangePassword } = parsed.user;

  return {
    user: {
      id,
      email,
      name,
      role: role ?? "user",
      mustChangePassword: mustChangePassword ?? false,
    },
    avatarImageId: null,
  };
}

/** The auth server stores several roles as a comma-separated list. */
export function hasRole(user: Pick<SessionUser, "role">, role: Role): boolean {
  const granted = user.role.split(",").map((name) => name.trim());
  return granted.includes(role);
}

/** Where a user lands after signing in when the URL names no destination. */
export function landingPath(user: Pick<SessionUser, "role">): "/admin" | "/account" {
  return hasRole(user, "admin") ? "/admin" : "/account";
}

export type AccessRedirect =
  { reason: "signed-out"; returnTo: string } | { reason: "password-change"; returnTo: string };

/**
 * Decides whether a request for a signed-in page has to go elsewhere first: to the login page
 * when nobody is signed in, and to the change-password page while the user still has an initial
 * password. `returnTo` is the path the user comes back to afterwards. The change-password page
 * itself passes `allowInitialPassword`, or it would send the user to itself.
 */
export function accessRedirect(
  session: Pick<Session, "user"> | null,
  returnTo: string,
  options: { allowInitialPassword?: boolean } = {},
): AccessRedirect | null {
  if (!session) {
    return { reason: "signed-out", returnTo };
  }

  if (session.user.mustChangePassword && !options.allowInitialPassword) {
    return { reason: "password-change", returnTo };
  }

  return null;
}

export function toProfile(user: SessionUser): { id: string; name: string; email: string } {
  return { id: user.id, name: user.name, email: user.email };
}

const lookupHeaderNames = ["cookie", "x-forwarded-host", "x-forwarded-proto"];

/**
 * The host that stands for a request without a public host. Only the dev server gets such a
 * request: the appliance's proxy names the public host on every request, but someone who opens
 * the dev server directly, at http://localhost:5173, skips that proxy. The dev server belongs to
 * the preview, so the request counts as one for the preview host. Outside development there is
 * no such host.
 */
export function directRequestHost(env: {
  NODE_ENV: string;
  PREVIEW_HOST?: string | undefined;
}): string | undefined {
  return env.NODE_ENV === "development" ? env.PREVIEW_HOST : undefined;
}

/**
 * Headers for the session lookup: the browser's cookie plus the public host and protocol, which
 * the auth server needs to find the cookie it issued for that host. The auth server refuses a
 * lookup that names no host it knows, so a request without a public host is sent as a plain HTTP
 * request for `directHost`, when there is one.
 */
export function sessionLookupHeaders(incoming: Headers, directHost?: string): Headers {
  const headers = new Headers();

  for (const name of lookupHeaderNames) {
    const value = incoming.get(name);

    if (value !== null) {
      headers.set(name, value);
    }
  }

  if (!headers.has("x-forwarded-host") && directHost !== undefined) {
    headers.set("x-forwarded-host", directHost);
    headers.set("x-forwarded-proto", "http");
  }

  return headers;
}
