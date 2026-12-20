import { createMiddleware } from "hono/factory";
import { type RequestOrigin, resolveOrigin } from "./hosts.ts";

export type OriginEnv = { Variables: { origin: RequestOrigin | null } };

/**
 * Puts the public origin of the request in `c.var.origin`, or null when the
 * forwarded host is not one of `hosts`. Each route decides what null means.
 */
export function trustedOrigin(hosts: readonly string[]) {
  return createMiddleware<OriginEnv>(async (c, next) => {
    c.set("origin", resolveOrigin(c.req.raw.headers, hosts));
    await next();
  });
}
