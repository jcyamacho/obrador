import { defineMiddleware } from "hono/handler";
import type { OriginEnv } from "@/origin/middleware.ts";
import { isSameOriginRequest } from "@/origin/same-origin.ts";
import type { SessionLookup, SessionUser } from "./better-auth.ts";
import { ADMIN_ROLE, hasRole } from "./roles.ts";

export type AdminEnv = OriginEnv & { Variables: { admin: SessionUser } };

/**
 * Lets a state-changing request through only when a page of the same origin sent it with the
 * session of an admin who has no password left to change, and puts that admin in `c.var.admin`.
 */
export function requireAdmin(getSessionUser: SessionLookup) {
  return defineMiddleware<AdminEnv>(async (c, next) => {
    const { headers } = c.req.raw;
    const { origin } = c.var;
    if (origin === null || !isSameOriginRequest(headers, origin)) {
      return c.json({ message: "Cross-origin request rejected." }, 403);
    }

    const user = await getSessionUser(headers, origin);
    if (user === null) {
      return c.json({ message: "Sign in first." }, 401);
    }
    if (!hasRole(user.role, ADMIN_ROLE)) {
      return c.json({ message: "Only an admin can do this." }, 403);
    }
    if (user.mustChangePassword) {
      return c.json({ message: "Change your password first." }, 403);
    }
    c.set("admin", user);
    await next();
  });
}
