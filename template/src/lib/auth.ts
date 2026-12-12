import { redirect } from "@tanstack/react-router";
import { createServerFn } from "@tanstack/react-start";
import { getRequestHeaders } from "@tanstack/react-start/server";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { profiles } from "@/db/schema";
import { env } from "@/env";
import { changePasswordPath } from "@/lib/redirect";
import {
  hasRole,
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
    headers: sessionLookupHeaders(incoming),
    signal: AbortSignal.timeout(lookupTimeoutMs),
  });

  if (!response.ok) {
    throw new Error(`The auth server answered ${response.status} to the session lookup.`);
  }

  const body: unknown = await response.json();
  return parseSession(body);
}

// SQLite allows one writer at a time, and this runs on every session lookup. Reading first
// keeps requests with an unchanged profile from taking the write lock at all.
async function syncProfile(user: SessionUser): Promise<void> {
  const profile = toProfile(user);

  const [stored] = await db
    .select({ name: profiles.name, email: profiles.email })
    .from(profiles)
    .where(eq(profiles.id, profile.id));

  if (stored?.name === profile.name && stored.email === profile.email) {
    return;
  }

  await db
    .insert(profiles)
    .values(profile)
    .onConflictDoUpdate({
      target: profiles.id,
      set: { name: profile.name, email: profile.email, updatedAt: new Date() },
    });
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

    if (session) {
      await syncProfile(session.user);
    }

    return session;
  },
);

/**
 * Returns the session or redirects: to `/login` when nobody is signed in, and to the auth
 * server's change-password page while the user still has an initial password. `returnTo` is the
 * path the user comes back to afterwards.
 */
export async function requireSession(returnTo = "/app"): Promise<Session> {
  const session = await getSession();

  if (!session) {
    throw redirect({ to: "/login", search: { redirect: returnTo } });
  }

  if (session.user.mustChangePassword) {
    throw redirect({ href: changePasswordPath(returnTo), reloadDocument: true });
  }

  return session;
}

/** Like `requireSession`, and sends a signed-in user without `role` to `/forbidden`. */
export async function requireRole(role: Role, returnTo?: string): Promise<Session> {
  const session = await requireSession(returnTo);

  if (!hasRole(session.user, role)) {
    throw redirect({ to: "/forbidden" });
  }

  return session;
}
