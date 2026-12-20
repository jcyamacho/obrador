import { Hono } from "hono";
import { validator } from "hono/validator";
import { z } from "zod";
import type { Database } from "./db/client.ts";
import { SETTINGS_ROW_ID, settings } from "./db/schema.ts";
import type { SessionLookup } from "./accounts/better-auth.ts";
import { ADMIN_ROLE, hasRole } from "./accounts/roles.ts";
import type { OriginEnv } from "./origin/middleware.ts";
import { isSameOriginRequest } from "./origin/same-origin.ts";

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

export type SettingsRoutesDeps = {
  store: SettingsStore;
  /**
   * Not stored: whether this installation can send email, so that a sign-in
   * page can hide or explain password recovery.
   */
  recoveryEnabled: boolean;
  getSessionUser: SessionLookup;
};

/** `/_auth/settings`: anyone may read the settings, and only an admin may change them. */
export function createSettingsRoutes(deps: SettingsRoutesDeps): Hono<OriginEnv> {
  const app = new Hono<OriginEnv>();

  app.get("/", async (c) => {
    const value = await deps.store.get();
    return c.json({ ...value, recoveryEnabled: deps.recoveryEnabled });
  });

  app.post(
    "/",
    async (c, next) => {
      const { headers } = c.req.raw;
      const { origin } = c.var;
      if (origin === null || !isSameOriginRequest(headers, origin)) {
        return c.json({ message: "Cross-origin request rejected." }, 403);
      }

      const user = await deps.getSessionUser(headers, origin.proto);
      if (user === null) {
        return c.json({ message: "Sign in first." }, 401);
      }
      if (!hasRole(user.role, ADMIN_ROLE)) {
        return c.json({ message: "Only an admin can change the settings." }, 403);
      }
      await next();
    },
    // A body that is not JSON, or that comes without a JSON content type, reaches
    // the schema as nothing and fails it.
    validator("json", (value, c) => {
      const parsed = settingsSchema.safeParse(value);
      if (!parsed.success) {
        return c.json({ message: 'Expected a body like { "signupEnabled": true }.' }, 400);
      }
      return parsed.data;
    }),
    async (c) => {
      const value = c.req.valid("json");
      await deps.store.set(value);
      return c.json(value);
    },
  );

  return app;
}
