import { z } from "zod";

export const AUTH_SESSION_URL = "http://127.0.0.1:4100/_auth/api/get-session";

const LOOKUP_TIMEOUT_MS = 5000;

/** Headers the auth server needs to find the session and its host's cookie. */
const FORWARDED_HEADERS = ["cookie", "x-forwarded-host", "x-forwarded-proto"] as const;

export type SessionUser = { id: string; isAdmin: boolean; mustChangePassword: boolean };

/** Rejects when the auth server cannot answer; resolves null when nobody is signed in. */
export type SessionLookup = (headers: Headers) => Promise<SessionUser | null>;

const sessionSchema = z
  .object({
    user: z.object({
      id: z.string().min(1),
      role: z.string().nullish(),
      mustChangePassword: z.boolean().nullish(),
    }),
  })
  .nullable();

/** The Admin plugin stores several roles as a comma-separated list. */
function hasAdminRole(role: string | null | undefined): boolean {
  return (role ?? "").split(",").some((name) => name.trim() === "admin");
}

export function parseSession(body: unknown): SessionUser | null {
  const parsed = sessionSchema.parse(body);
  if (parsed === null) {
    return null;
  }
  return {
    id: parsed.user.id,
    isAdmin: hasAdminRole(parsed.user.role),
    mustChangePassword: parsed.user.mustChangePassword === true,
  };
}

export function sessionLookupHeaders(incoming: Headers): Headers {
  const entries = FORWARDED_HEADERS.flatMap((name) => {
    const value = incoming.get(name);
    return value === null ? [] : [[name, value] as [string, string]];
  });
  return new Headers(entries);
}

/** Asks the auth server who the caller is, exactly as the seed app does. */
export function createSessionLookup(fetchImpl: typeof fetch = fetch): SessionLookup {
  return async (incoming) => {
    const response = await fetchImpl(AUTH_SESSION_URL, {
      headers: sessionLookupHeaders(incoming),
      signal: AbortSignal.timeout(LOOKUP_TIMEOUT_MS),
    });
    if (!response.ok) {
      throw new Error(`The auth server answered ${response.status} to the session lookup`);
    }
    const body: unknown = await response.json();
    return parseSession(body);
  };
}
