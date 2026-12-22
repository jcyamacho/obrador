import { createMiddleware } from "hono/factory";
import type { OriginEnv } from "@/origin/middleware.ts";
import { isSameOriginRequest } from "@/origin/same-origin.ts";
import type { SessionLookup, SessionUser } from "./better-auth.ts";
import { ADMIN_ROLE, hasRole } from "./roles.ts";

export type AdminEnv = OriginEnv & { Variables: { admin: SessionUser } };

/**
 * Lets a state-changing request through only when a page of the same origin sent it with an
 * admin's session, and puts that admin in `c.var.admin`.
 */
export function requireAdmin(getSessionUser: SessionLookup) {
  return createMiddleware<AdminEnv>(async (c, next) => {
    const { headers } = c.req.raw;
    const { origin } = c.var;
    if (origin === null || !isSameOriginRequest(headers, origin)) {
      return c.json({ message: "Cross-origin request rejected." }, 403);
    }

    const user = await getSessionUser(headers, origin.proto);
    if (user === null) {
      return c.json({ message: "Sign in first." }, 401);
    }
    if (!hasRole(user.role, ADMIN_ROLE)) {
      return c.json({ message: "Only an admin can do this." }, 403);
    }
    c.set("admin", user);
    await next();
  });
}
