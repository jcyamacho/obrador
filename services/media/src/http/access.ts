import type { Context } from "hono";
import { csrf } from "hono/csrf";
import { defineMiddleware } from "hono/handler";
import { errorResponse } from "./errors.ts";
import type { Store, StoreName } from "@/storage/stores.ts";
import { type Hosts, type RequestSite, resolveSite } from "./hosts.ts";
import type { SessionLookup, SessionUser } from "./session.ts";

export type SiteEnv = { Variables: { site: RequestSite; store: Store } };
export type SessionEnv = { Variables: { user: SessionUser } };

/** Refuses any host but the app and preview hosts, and gives the request its host's store. */
export function requireSite(hosts: Hosts, stores: Record<StoreName, Store>) {
  return defineMiddleware<SiteEnv>(async (c, next) => {
    const site = resolveSite(c.req.raw.headers, hosts);
    if (site === null) {
      return errorResponse(c, "unknown_host");
    }
    c.set("site", site);
    c.set("store", stores[site.store]);
    await next();
  });
}

/**
 * Refuses a state-changing request with a form body unless the browser marks it as same-origin
 * with `Sec-Fetch-Site` or its `Origin` is the request's site. Runs after `requireSite`.
 */
export const requireSameOrigin = csrf({
  origin: (origin, c: Context<SiteEnv>) => origin.toLowerCase() === c.var.site.origin,
});

/** Refuses a request without a session at the auth server, and gives it the signed-in user. */
export function requireSession(lookUpSession: SessionLookup) {
  return defineMiddleware<SessionEnv>(async (c, next) => {
    const user = await lookUpSession(c.req.raw.headers);
    if (user === null) {
      return errorResponse(c, "unauthenticated");
    }
    c.set("user", user);
    await next();
  });
}
