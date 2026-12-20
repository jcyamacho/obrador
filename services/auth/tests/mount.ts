import { type Env, Hono } from "hono";
import { trustedOrigin } from "@/origin/middleware.ts";

/** For tests: `routes` mounted at `path` behind the origin middleware, as the app mounts them. */
export function mount<E extends Env>(path: string, routes: Hono<E>, hosts: readonly string[]) {
  const app = new Hono();
  app.use(trustedOrigin(hosts));
  app.route(path, routes);
  return app;
}
