import { Hono } from "hono";
import { validator } from "hono/validator";
import { z } from "zod";
import type { Database } from "./db/client.ts";
import { SETTINGS_ROW_ID, settings } from "./db/schema.ts";
import type { SessionLookup } from "./accounts/better-auth.ts";
import { type AdminEnv, requireAdmin } from "./accounts/require-admin.ts";

const settingsSchema = z.strictObject({ signupEnabled: z.boolean() });

export type Settings = z.infer<typeof settingsSchema>;

export type SettingsStore = {
  get(): Promise<Settings>;
  set(value: Settings): Promise<void>;
};

/** `defaults` holds until an admin changes a setting. */
export function createSettingsStore(db: Database, defaults: Settings): SettingsStore {
  return {
    async get() {
      const rows = await db
        .select({ signupEnabled: settings.signupEnabled })
        .from(settings)
        .limit(1);
      return rows[0] ?? defaults;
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
export function createSettingsRoutes(deps: SettingsRoutesDeps): Hono<AdminEnv> {
  const app = new Hono<AdminEnv>();

  app.get("/", async (c) => {
    const value = await deps.store.get();
    return c.json({ ...value, recoveryEnabled: deps.recoveryEnabled });
  });

  app.post(
    "/",
    requireAdmin(deps.getSessionUser),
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
