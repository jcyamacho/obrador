import { Hono } from "hono";
import type { SessionLookup } from "./accounts/better-auth.ts";
import { type AdminEnv, requireAdmin } from "./accounts/require-admin.ts";

export type UserRoutesDeps = {
  getSessionUser: SessionLookup;
  /** Returns the new password, or null when the user does not exist. */
  setTemporaryPassword: (userId: string) => Promise<string | null>;
};

/**
 * `/_auth/users`: the user administration that Better Auth's Admin plugin does not cover. Its
 * `set-user-password` takes the password from the browser, keeps the user's sessions open and
 * does not make the user change the password.
 */
export function createUserRoutes(deps: UserRoutesDeps): Hono<AdminEnv> {
  const app = new Hono<AdminEnv>();

  app.post("/:id/temporary-password", requireAdmin(deps.getSessionUser), async (c) => {
    const userId = c.req.param("id");
    if (userId === c.var.admin.id) {
      return c.json({ message: "Change your own password on your account page." }, 400);
    }

    const temporaryPassword = await deps.setTemporaryPassword(userId);
    if (temporaryPassword === null) {
      return c.json({ message: "This user does not exist." }, 404);
    }
    return c.json({ temporaryPassword });
  });

  return app;
}
