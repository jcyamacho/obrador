import { redirect } from "@tanstack/react-router";
import { createServerFn } from "@tanstack/react-start";
import { db } from "@/db";
import { syncProfile } from "@/db/profiles";
import { env } from "@/env";
import { safeRedirectPath } from "@/lib/redirect";
import {
  accessRedirect,
  hasRole,
  landingPath,
  parseSession,
  type Role,
  type Session,
  toProfile,
} from "@/lib/session";
import { callerHeaders } from "@/server/caller-headers.server";

const lookupTimeoutMs = 5000;

async function lookUpSession(): Promise<Session | null> {
  const url = new URL("/_auth/api/get-session", env.AUTH_INTERNAL_URL);
  const response = await fetch(url, {
    headers: callerHeaders(),
    signal: AbortSignal.timeout(lookupTimeoutMs),
  });

  if (!response.ok) {
    throw new Error(`The auth server answered ${response.status} to the session lookup.`);
  }

  const body: unknown = await response.json();
  return parseSession(body);
}

/**
 * The session as the auth server confirms it, or `null` when nobody is signed in. It fails when the
 * auth server does not answer, so that a protected page does not send a signed-in user to `/login`.
 * It keeps the user's row in `profiles` up to date.
 */
const getConfirmedSession = createServerFn({ method: "GET" }).handler(
  async (): Promise<Session | null> => {
    const session = await lookUpSession();

    if (!session) {
      return null;
    }

    const avatarImageId = await syncProfile(db, toProfile(session.user));

    return { ...session, avatarImageId };
  },
);

/**
 * The current session, or `null` when nobody is signed in or the auth server does not answer. So a
 * page that everybody can open still works without the auth server. To protect a page or data, use
 * `requireSession` or `requireRole`. Works in `beforeLoad`, loaders and server functions.
 */
export const getSession = createServerFn({ method: "GET" }).handler(
  async (): Promise<Session | null> => {
    // A visitor without cookies has no session, so most page views need no lookup.
    if (!callerHeaders().has("cookie")) {
      return null;
    }

    try {
      return await getConfirmedSession();
    } catch (error) {
      console.error(
        "The visitor is treated as signed out because the session lookup failed.",
        error,
      );
      return null;
    }
  },
);

async function sessionOrRedirect(
  returnTo: string,
  options: { allowInitialPassword?: boolean },
): Promise<Session> {
  const session = await getConfirmedSession();
  const elsewhere = accessRedirect(session, returnTo, options);

  if (elsewhere?.reason === "signed-out") {
    throw redirect({ to: "/login", search: { redirect: elsewhere.returnTo } });
  }

  if (elsewhere?.reason === "password-change") {
    throw redirect({ to: "/change-password", search: { redirect: elsewhere.returnTo } });
  }

  if (!session) {
    throw new Error("A request without a session was not redirected.");
  }

  return session;
}

/**
 * Returns the session or redirects: to `/login` when nobody is signed in, and to
 * `/change-password` while the user still has an initial password. `returnTo` is the path the
 * user comes back to afterwards.
 */
export function requireSession(returnTo = "/account"): Promise<Session> {
  return sessionOrRedirect(returnTo, {});
}

/**
 * Like `requireSession`, but lets a user with an initial password through. Only the page
 * where that password is changed uses it.
 */
export function requireSignedIn(returnTo: string): Promise<Session> {
  return sessionOrRedirect(returnTo, { allowInitialPassword: true });
}

/**
 * Where the browser goes right after a sign-in: the path the URL asked for when it is a safe
 * one, else the landing page for the user's role.
 */
export async function destinationAfterSignIn(requested: string | undefined): Promise<string> {
  const session = await getConfirmedSession();
  const fallback = session ? landingPath(session.user) : "/account";

  return safeRedirectPath(requested, fallback);
}

/**
 * For the pages with a sign-in or sign-up form: sends someone who is already signed in to where
 * those forms would send them.
 */
export async function redirectSignedIn(requested: string | undefined): Promise<void> {
  const session = await getConfirmedSession();

  if (session) {
    throw redirect({ href: safeRedirectPath(requested, landingPath(session.user)) });
  }
}

/** Like `requireSession`, and sends a signed-in user without `role` to `/forbidden`. */
export async function requireRole(role: Role, returnTo?: string): Promise<Session> {
  const session = await requireSession(returnTo);

  if (!hasRole(session.user, role)) {
    throw redirect({ to: "/forbidden" });
  }

  return session;
}
