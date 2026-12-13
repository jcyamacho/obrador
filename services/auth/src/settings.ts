import { z } from "zod";
import type { Database } from "./db/client.ts";
import { SETTINGS_ROW_ID, settings } from "./db/schema.ts";
import { type RequestOrigin, resolveOrigin } from "./hosts.ts";
import { ADMIN_ROLE, hasRole } from "./roles.ts";
import type { SessionUser } from "./verify.ts";

const settingsSchema = z.strictObject({ signupEnabled: z.boolean() });

export type Settings = z.infer<typeof settingsSchema>;

export type SettingsStore = {
  get(): Promise<Settings>;
  set(value: Settings): Promise<void>;
};

const DEFAULT_SETTINGS: Settings = { signupEnabled: true };

export function createSettingsStore(db: Database): SettingsStore {
  return {
    async get() {
      const rows = await db
        .select({ signupEnabled: settings.signupEnabled })
        .from(settings)
        .limit(1);
      return rows[0] ?? DEFAULT_SETTINGS;
    },
    async set(value) {
      const row = { signupEnabled: value.signupEnabled, updatedAt: new Date() };
      await db
        .insert(settings)
        .values({ id: SETTINGS_ROW_ID, ...row })
        .onConflictDoUpdate({ target: settings.id, set: row });
    },
  };
}

/**
 * True when a state-changing request was sent by a page of the same origin.
 * A browser always sends `Origin` on a POST, so a missing header is rejected too.
 */
export function isSameOriginRequest(headers: Headers, origin: RequestOrigin): boolean {
  const fetchSite = headers.get("sec-fetch-site");
  if (fetchSite !== null && fetchSite !== "same-origin") {
    return false;
  }
  return headers.get("origin")?.toLowerCase() === origin.origin;
}

function json(body: unknown, status = 200): Response {
  return Response.json(body, { status, headers: { "cache-control": "no-store" } });
}

/**
 * Public. `recoveryEnabled` is not stored: it says whether this installation
 * can send email, so that a sign-in page can hide or explain password recovery.
 */
export async function handleGetSettings(
  store: SettingsStore,
  recoveryEnabled: boolean,
): Promise<Response> {
  const value = await store.get();
  return json({ ...value, recoveryEnabled });
}

export type PostSettingsDeps = {
  hosts: readonly string[];
  store: SettingsStore;
  getSessionUser: (headers: Headers, origin: RequestOrigin) => Promise<SessionUser | null>;
};

export async function handlePostSettings(
  request: Request,
  deps: PostSettingsDeps,
): Promise<Response> {
  const origin = resolveOrigin(request.headers, deps.hosts);
  if (origin === null || !isSameOriginRequest(request.headers, origin)) {
    return json({ message: "Cross-origin request rejected." }, 403);
  }

  // A JSON content type cannot be sent by an HTML form, which keeps this
  // endpoint out of reach of a plain cross-site form post as well.
  const contentType = request.headers.get("content-type") ?? "";
  if (!contentType.toLowerCase().startsWith("application/json")) {
    return json({ message: "Content-Type must be application/json." }, 415);
  }

  const user = await deps.getSessionUser(request.headers, origin);
  if (user === null) {
    return json({ message: "Sign in first." }, 401);
  }
  if (!hasRole(user.role, ADMIN_ROLE)) {
    return json({ message: "Only an admin can change the settings." }, 403);
  }

  const body: unknown = await request.json().catch(() => undefined);
  const parsed = settingsSchema.safeParse(body);
  if (!parsed.success) {
    return json({ message: 'Expected a body like { "signupEnabled": true }.' }, 400);
  }

  await deps.store.set(parsed.data);
  return json(parsed.data);
}
