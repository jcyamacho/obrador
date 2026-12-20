import { redirect } from "@tanstack/react-router";
import { createServerFn } from "@tanstack/react-start";
import { getRequestHeaders } from "@tanstack/react-start/server";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { profiles } from "@/db/schema";
import { env } from "@/env";
import { safeRedirectPath } from "@/lib/redirect";
import {
  accessRedirect,
  directRequestHost,
  hasRole,
  landingPath,
  parseSession,
  type Role,
  type Session,
  type SessionUser,
  sessionLookupHeaders,
  toProfile,
} from "@/lib/session";

const lookupTimeoutMs = 5000;

async function lookUpSession(incoming: Headers): Promise<Session | null> {
  const url = new URL("/_auth/api/get-session", env.AUTH_INTERNAL_URL);
  const response = await fetch(url, {
    headers: sessionLookupHeaders(incoming, directRequestHost(env)),
    signal: AbortSignal.timeout(lookupTimeoutMs),
  });

  if (!response.ok) {
    throw new Error(`The auth server answered ${response.status} to the session lookup.`);
  }

  const body: unknown = await response.json();
  return parseSession(body);
}

// SQLite allows one writer at a time, and this runs on every session lookup. Reading first
// keeps requests with an unchanged profile from taking the write lock at all. The read also
// brings the avatar, which every signed-in page shows in its header.
async function syncProfile(user: SessionUser): Promise<string | null> {
  const profile = toProfile(user);

  const [stored] = await db
    .select({ name: profiles.name, email: profiles.email, avatar: profiles.avatarImageId })
    .from(profiles)
    .where(eq(profiles.id, profile.id));
  const avatarImageId = stored?.avatar ?? null;

  if (stored?.name === profile.name && stored.email === profile.email) {
    return avatarImageId;
  }

  await db
    .insert(profiles)
    .values(profile)
    .onConflictDoUpdate({
      target: profiles.id,
      set: { name: profile.name, email: profile.email, updatedAt: new Date() },
    });

  return avatarImageId;
}

/**
 * The current session, or `null` when nobody is signed in. It asks the auth server on every call
 * and keeps the user's row in `profiles` up to date. Works in `beforeLoad`, loaders and server
 * functions.
 */
export const getSession = createServerFn({ method: "GET" }).handler(
  async (): Promise<Session | null> => {
    const incoming = getRequestHeaders();
    const session = await lookUpSession(incoming);

    if (!session) {
      return null;
    }

    const avatarImageId = await syncProfile(session.user);

    return { ...session, avatarImageId };
  },
);

async function sessionOrRedirect(
  returnTo: string,
  options: { allowInitialPassword?: boolean },
): Promise<Session> {
  const session = await getSession();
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
  const session = await getSession();
  const fallback = session ? landingPath(session.user) : "/account";

  return safeRedirectPath(requested, fallback);
}

/** Like `requireSession`, and sends a signed-in user without `role` to `/forbidden`. */
export async function requireRole(role: Role, returnTo?: string): Promise<Session> {
  const session = await requireSession(returnTo);

  if (!hasRole(session.user, role)) {
    throw redirect({ to: "/forbidden" });
  }

  return session;
}
