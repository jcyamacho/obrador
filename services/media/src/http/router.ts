import { Hono } from "hono";
import { HTTPException } from "hono/http-exception";
import { methodNotAllowed } from "hono/method-not-allowed";
import { ImageRefusal, MAX_PIXELS } from "@/images/process.ts";
import { QueueFullError } from "@/images/queue.ts";
import type { Limits } from "@/limits.ts";
import { moduleLogger } from "@/logging.ts";
import type { Store, StoreName } from "@/storage/stores.ts";
import { requireSession, requireSite } from "./access.ts";
import { errorResponse } from "./errors.ts";
import { fileRoutes } from "./files.ts";
import type { Hosts } from "./hosts.ts";
import { MEDIA_PREFIX } from "./image-json.ts";
import { imageRoutes } from "./images.ts";
import type { SessionLookup } from "./session.ts";

const log = moduleLogger("router");

export type RouterDeps = {
  hosts: Hosts;
  stores: Record<StoreName, Store>;
  lookUpSession: SessionLookup;
  limits: Limits;
  now: () => Date;
  newId: () => string;
  /** Whether the volume that holds the stores can take another upload. */
  hasRoom: () => Promise<boolean>;
};

/** Everything the media service answers under `/_media`. */
export function createRouter(deps: RouterDeps): (request: Request) => Promise<Response> {
  const app = new Hono();
  const site = requireSite(deps.hosts, deps.stores);
  const session = requireSession(deps.lookUpSession);

  app.onError((error, c) => {
    if (error instanceof ImageRefusal) {
      return errorResponse(c, error.reason);
    }
    if (error instanceof QueueFullError) {
      return errorResponse(c, "busy");
    }
    // The form validator raises 400 for a body that cannot be read as a form, and the
    // same-origin check raises 403.
    if (error instanceof HTTPException && error.status === 400) {
      return errorResponse(c, "bad_request");
    }
    if (error instanceof HTTPException && error.status === 403) {
      return errorResponse(c, "cross_origin");
    }
    log.error("{method} {path} failed: {error}", {
      method: c.req.method,
      path: c.req.path,
      error,
    });
    return c.text("Internal server error\n", 500);
  });

  app.notFound((c) => errorResponse(c, "not_found"));

  // Image files set their own caching; no other answer may be stored.
  app.use(async (c, next) => {
    await next();
    if (!c.res.headers.has("cache-control")) {
      c.header("cache-control", "no-store");
    }
  });

  app.use(
    methodNotAllowed({
      app,
      onMethodNotAllowed: (c, methods) =>
        c.text("Method not allowed\n", 405, { allow: methods.join(", ") }),
    }),
  );

  app.get(`${MEDIA_PREFIX}/healthz`, (c) => {
    try {
      deps.stores.prod.index.ping();
      deps.stores.dev.index.ping();
    } catch (error) {
      log.error("Health check failed: {error}", { error });
      return c.json({ status: "unavailable" }, 503);
    }
    return c.json({ status: "ok" });
  });

  // Public: what a page needs to check a file before sending it.
  app.get(`${MEDIA_PREFIX}/api/limits`, (c) =>
    c.json({ maxFileBytes: deps.limits.maxFileBytes, maxPixels: MAX_PIXELS }),
  );

  app.route(
    `${MEDIA_PREFIX}/api/images`,
    imageRoutes({
      site,
      session,
      limits: deps.limits,
      now: deps.now,
      newId: deps.newId,
      hasRoom: deps.hasRoom,
    }),
  );

  // Mounted after the API routes, which `<id>/<variant>` would otherwise shadow.
  app.route(MEDIA_PREFIX, fileRoutes(site));

  return async (request) => app.fetch(request);
}
