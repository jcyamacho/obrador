import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { HTTPException } from "hono/http-exception";
import { methodNotAllowed } from "hono/method-not-allowed";
import { type AuthGateway, BASE_PATH, type SessionUser } from "./accounts/better-auth.ts";
import { moduleLogger } from "./logging.ts";
import { resolveOrigin } from "./origin/hosts.ts";
import { type OriginEnv, trustedOrigin } from "./origin/middleware.ts";
import type { PageEnv } from "./pages/layout.tsx";
import { createPageRoutes } from "./pages/routes.tsx";
import { createPreviewRoutes } from "./preview/routes.tsx";
import { createSettingsRoutes, type SettingsStore } from "./settings.ts";
import { createUserRoutes } from "./users.ts";
import { createVerifyRoutes } from "./verify.tsx";

const log = moduleLogger("router");

/** Auth requests are small JSON documents; anything larger is refused. */
export const MAX_BODY_BYTES = 100 * 1024;

/** A separate set of users, sessions and settings, with every operation on them. */
export type Accounts = {
  auth: AuthGateway;
  settings: SettingsStore;
  /** Returns the new password, or null when the user does not exist. */
  setTemporaryPassword: (userId: string) => Promise<string | null>;
};

type SharedDeps = {
  agentHost: string;
  /** The name of the installation, if it has one of its own. */
  siteName: string | undefined;
  /** Rejects when the database of the website's accounts does not answer. */
  pingDatabase: () => Promise<void>;
  recoveryEnabled: boolean;
};

export type AppDeps = SharedDeps & {
  /** The hosts of the website and the agent, which share the website's accounts. */
  hosts: readonly string[];
  website: Accounts;
  /**
   * Undefined when the installation has no preview. Its accounts are null when their database
   * cannot be used, and then every request for the preview host is refused.
   */
  preview: { host: string; accounts: Accounts | null } | undefined;
  /** Signs the pass that opens the preview. */
  secret: string;
  /** The user of an open session of the website's accounts, or null once it has ended. */
  findSessionUser: (sessionId: string) => Promise<SessionUser | null>;
};

/**
 * The auth server. The host of a request selects the accounts here, once, and the routes behind
 * that choice know no other accounts. So a new route cannot act on the website's accounts for a
 * request of the preview.
 */
export function createApp(deps: AppDeps): Hono {
  const { hosts, website, preview } = deps;
  const checks = createChecks(deps);
  const websiteApp = createAccountsApp(website, hosts, checks, deps);

  const app = new Hono();
  if (preview !== undefined) {
    const previewHosts = [preview.host];
    const previewApp =
      preview.accounts === null
        ? createUnavailablePreview()
        : createAccountsApp(preview.accounts, previewHosts, checks, deps);

    app.all("*", async (c, next) => {
      const onPreview = resolveOrigin(c.req.raw.headers, previewHosts) !== null;
      if (!onPreview) {
        await next();
        return;
      }
      return previewApp.fetch(c.req.raw);
    });
  }
  app.all("*", (c) => websiteApp.fetch(c.req.raw));
  return app;
}

/** Traefik shows this answer to whoever opens the preview, because its check gets it too. */
function createUnavailablePreview(): Hono {
  const app = new Hono();
  app.all("*", (c) => {
    c.header("cache-control", "no-store");
    return c.text("The preview is closed: its accounts are damaged. See the container log.\n", 503);
  });
  return app;
}

/**
 * What Traefik asks before it lets a request reach the agent, the panel or the preview. All of
 * these depend on an admin of the website's accounts, on every host.
 */
function createChecks(deps: AppDeps): Hono<OriginEnv> {
  const { hosts, preview, website } = deps;
  const { getSession, getSessionUser } = website.auth;
  const checks = new Hono<OriginEnv>();

  checks.route("/verify", createVerifyRoutes({ hosts, getSessionUser }));

  if (preview !== undefined) {
    checks.route(
      "/",
      createPreviewRoutes({
        agentHost: deps.agentHost,
        previewHost: preview.host,
        secret: deps.secret,
        getSession,
        findSessionUser: deps.findSessionUser,
      }),
    );
  }
  return checks;
}

/** Every route for one set of accounts, behind the rules that hold for all of them. */
function createAccountsApp(
  accounts: Accounts,
  hosts: readonly string[],
  checks: Hono<OriginEnv>,
  deps: SharedDeps,
): Hono<OriginEnv & PageEnv> {
  const app = new Hono<OriginEnv & PageEnv>();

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

  app.use(trustedOrigin(hosts));

  app.use(async (c, next) => {
    c.set("brand", deps.siteName ?? "Obrador");
    await next();
  });

  app.all(`${BASE_PATH}/*`, (c) => {
    // Better Auth throws for a host outside its allowlist; answer before it does.
    const { origin } = c.var;
    if (origin === null) {
      return c.json({ message: "Unknown host." }, 400);
    }
    return accounts.auth.handle(c.req.raw, origin);
  });

  const routes = new Hono<OriginEnv>();
  const { settings, setTemporaryPassword } = accounts;
  const { getSessionUser, providers } = accounts.auth;

  routes.route("/", checks);

  routes.route(
    "/settings",
    createSettingsRoutes({
      store: settings,
      recoveryEnabled: deps.recoveryEnabled,
      getSessionUser,
    }),
  );

  routes.route("/users", createUserRoutes({ getSessionUser, setTemporaryPassword }));

  routes.route(
    "/",
    createPageRoutes({
      agentHost: deps.agentHost,
      getSessionUser,
      settings,
      recoveryEnabled: deps.recoveryEnabled,
      providers,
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
