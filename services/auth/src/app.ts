import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { HTTPException } from "hono/http-exception";
import { methodNotAllowed } from "hono/method-not-allowed";
import { type AuthGateway, BASE_PATH, type SessionUser } from "./accounts/better-auth.ts";
import { moduleLogger } from "./logging.ts";
import { type OriginEnv, trustedOrigin } from "./origin/middleware.ts";
import { createPageRoutes } from "./pages/routes.tsx";
import { createPreviewRoutes } from "./preview/routes.tsx";
import { createSettingsRoutes, type SettingsStore } from "./settings.ts";
import { createUserRoutes } from "./users.ts";
import { createVerifyRoutes } from "./verify.tsx";

const log = moduleLogger("router");

/** Auth requests are small JSON documents; anything larger is refused. */
export const MAX_BODY_BYTES = 100 * 1024;

export type AppDeps = {
  hosts: readonly string[];
  agentHost: string;
  /** Undefined when the installation has no preview. */
  previewHost: string | undefined;
  /** Signs the pass that opens the preview. */
  secret: string;
  auth: AuthGateway;
  settings: SettingsStore;
  /** Rejects when the database does not answer. */
  pingDatabase: () => Promise<void>;
  recoveryEnabled: boolean;
  /** Returns the new password, or null when the user does not exist. */
  setTemporaryPassword: (userId: string) => Promise<string | null>;
  /** The user of an open session, or null once the session has ended. */
  findSessionUser: (sessionId: string) => Promise<SessionUser | null>;
};

/** Every route of the auth server behind the rules that hold for all of them. */
export function createApp(deps: AppDeps): Hono<OriginEnv> {
  const app = new Hono<OriginEnv>();

  app.onError((error, c) => {
    // Hono's validator throws for a body it cannot read; answer like every other refusal.
    if (error instanceof HTTPException) {
      return c.json({ message: error.message }, error.status);
    }
    log.error("{method} {pathname} failed: {error}", {
      method: c.req.method,
      pathname: c.req.path,
      error,
    });
    return c.text("Internal server error\n", 500);
  });

  app.notFound((c) => c.text("Not found\n", 404));

  // Bun builds the URL from the Host header, which a client can make unparseable.
  app.use(async (c, next) => {
    if (!URL.canParse(c.req.url)) {
      return c.text("Bad request\n", 400);
    }
    await next();
  });

  app.use(async (c, next) => {
    await next();
    c.header("cache-control", "no-store");
  });

  // `maxRequestBodySize` in `Bun.serve` is what bounds the body, whatever its
  // framing. This answers 413 for a declared length without reading any of it.
  app.use(
    bodyLimit({
      maxSize: MAX_BODY_BYTES,
      onError: (c) => c.text("Payload too large\n", 413),
    }),
  );

  app.use(
    methodNotAllowed({
      app,
      onMethodNotAllowed: (c, methods) =>
        c.text("Method not allowed\n", 405, { allow: methods.join(", ") }),
    }),
  );

  app.use(trustedOrigin(deps.hosts));

  app.all(`${BASE_PATH}/*`, (c) => {
    // Better Auth throws for a host outside its allowlist; answer before it does.
    const { origin } = c.var;
    if (origin === null) {
      return c.json({ message: "Unknown host." }, 400);
    }
    return deps.auth.handle(c.req.raw, origin);
  });

  const routes = new Hono<OriginEnv>();
  const { getSessionUser } = deps.auth;

  routes.route("/verify", createVerifyRoutes({ getSessionUser }));

  if (deps.previewHost !== undefined) {
    routes.route(
      "/",
      createPreviewRoutes({
        agentHost: deps.agentHost,
        previewHost: deps.previewHost,
        secret: deps.secret,
        getSession: deps.auth.getSession,
        findSessionUser: deps.findSessionUser,
      }),
    );
  }

  routes.route(
    "/settings",
    createSettingsRoutes({
      store: deps.settings,
      recoveryEnabled: deps.recoveryEnabled,
      getSessionUser,
    }),
  );

  routes.route(
    "/users",
    createUserRoutes({ getSessionUser, setTemporaryPassword: deps.setTemporaryPassword }),
  );

  routes.route(
    "/",
    createPageRoutes({
      agentHost: deps.agentHost,
      getSessionUser,
      settings: deps.settings,
      recoveryEnabled: deps.recoveryEnabled,
      providers: deps.auth.providers,
    }),
  );

  routes.get("/healthz", async (c) => {
    try {
      await deps.pingDatabase();
    } catch (error) {
      log.error("Health check failed: {error}", { error });
      return c.json({ status: "unavailable" }, 503);
    }
    return c.json({ status: "ok" });
  });

  app.route("/_auth", routes);

  return app;
}
