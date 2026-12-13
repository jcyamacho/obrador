import { type AuthGateway, BASE_PATH } from "./auth.ts";
import { hostnameOf, type RequestOrigin, resolveOrigin } from "./hosts.ts";
import { moduleLogger } from "./logging.ts";
import { changePasswordPage } from "./pages/change-password.ts";
import { forgotPasswordPage } from "./pages/forgot-password.ts";
import { htmlResponse } from "./pages/layout.ts";
import { loginPage } from "./pages/login.ts";
import type { Provider } from "./pages/providers.ts";
import { resetPasswordPage } from "./pages/reset-password.ts";
import { signupPage } from "./pages/signup.ts";
import { afterPasswordChange, sanitizeRedirect } from "./redirect.ts";
import { ADMIN_ROLE, hasRole } from "./roles.ts";
import { handleGetSettings, handlePostSettings, type SettingsStore } from "./settings.ts";
import { handleVerify } from "./verify.ts";

const log = moduleLogger("router");

export type RouterDeps = {
  hosts: readonly string[];
  agentHost: string;
  auth: AuthGateway;
  settings: SettingsStore;
  /** Rejects when the database does not answer. */
  pingDatabase: () => Promise<void>;
  recoveryEnabled: boolean;
  providers: readonly Provider[];
  newNonce: () => string;
};

type Handler = (request: Request, url: URL) => Promise<Response>;

function text(message: string, status: number, headers: Record<string, string> = {}): Response {
  return new Response(`${message}\n`, {
    status,
    headers: {
      "content-type": "text/plain; charset=utf-8",
      "cache-control": "no-store",
      ...headers,
    },
  });
}

export function createRouter(deps: RouterDeps): (request: Request) => Promise<Response> {
  const getSessionUser = (headers: Headers, origin: RequestOrigin) =>
    deps.auth.getSessionUser(headers, origin.proto);

  const page = (
    render: (redirect: string, nonce: string, url: URL) => Promise<string>,
  ): Handler => {
    return async (_request, url) => {
      const redirect = sanitizeRedirect(url.searchParams.get("redirect"));
      const nonce = deps.newNonce();
      const html = await render(redirect, nonce, url);
      return htmlResponse(html, nonce);
    };
  };

  const changePassword: Handler = async (request, url) => {
    const redirect = sanitizeRedirect(url.searchParams.get("redirect"));
    const origin = resolveOrigin(request.headers, deps.hosts);
    const user = origin === null ? null : await getSessionUser(request.headers, origin);

    if (origin !== null && user === null) {
      const back = `/_auth/change-password?redirect=${encodeURIComponent(redirect)}`;
      const location = `${origin.origin}/_auth/login?redirect=${encodeURIComponent(back)}`;
      return new Response(null, {
        status: 302,
        headers: { location, "cache-control": "no-store" },
      });
    }

    const nonce = deps.newNonce();
    const required = user?.mustChangePassword === true;
    const target = afterPasswordChange({
      redirect,
      initialChange: required,
      isAdmin: hasRole(user?.role, ADMIN_ROLE),
      onAgentHost: origin !== null && hostnameOf(origin.host) === deps.agentHost,
    });
    return htmlResponse(changePasswordPage({ redirect: target, nonce, required }), nonce);
  };

  const healthz: Handler = async () => {
    try {
      await deps.pingDatabase();
    } catch (error) {
      log.error("Health check failed: {error}", { error });
      return Response.json({ status: "unavailable" }, { status: 503 });
    }
    return Response.json({ status: "ok" });
  };

  const routes: Record<string, Partial<Record<string, Handler>>> = {
    "/_auth/verify": {
      GET: (request) =>
        handleVerify(request, { hosts: deps.hosts, getSessionUser, newNonce: deps.newNonce }),
    },
    "/_auth/login": {
      GET: page(async (redirect, nonce) => {
        const { signupEnabled } = await deps.settings.get();
        return loginPage({ redirect, nonce, signupEnabled, providers: deps.providers });
      }),
    },
    "/_auth/signup": {
      GET: page(async (redirect, nonce) => {
        const { signupEnabled } = await deps.settings.get();
        return signupPage({ redirect, nonce, signupEnabled, providers: deps.providers });
      }),
    },
    "/_auth/forgot-password": {
      GET: page(async (redirect, nonce) =>
        forgotPasswordPage({ redirect, nonce, recoveryEnabled: deps.recoveryEnabled }),
      ),
    },
    "/_auth/reset-password": {
      GET: page(async (redirect, nonce, url) => {
        const linkValid = url.searchParams.has("token") && !url.searchParams.has("error");
        return resetPasswordPage({ redirect, nonce, linkValid });
      }),
    },
    "/_auth/change-password": { GET: changePassword },
    "/_auth/settings": {
      GET: () => handleGetSettings(deps.settings, deps.recoveryEnabled),
      POST: (request) =>
        handlePostSettings(request, { hosts: deps.hosts, store: deps.settings, getSessionUser }),
    },
    "/_auth/healthz": { GET: healthz },
  };

  const api: Handler = async (request) => {
    // Better Auth throws for a host outside its allowlist; answer before it does.
    const origin = resolveOrigin(request.headers, deps.hosts);
    if (origin === null) {
      return Response.json({ message: "Unknown host." }, { status: 400 });
    }
    return deps.auth.handle(request, origin.proto);
  };

  const dispatch = async (request: Request, url: URL): Promise<Response> => {
    const { pathname } = url;

    if (pathname === BASE_PATH || pathname.startsWith(`${BASE_PATH}/`)) {
      return api(request, url);
    }

    const methods = routes[pathname];
    if (methods === undefined) {
      return text("Not found", 404);
    }

    const method = request.method === "HEAD" ? "GET" : request.method;
    const handler = methods[method];
    if (handler === undefined) {
      return text("Method not allowed", 405, { allow: Object.keys(methods).join(", ") });
    }
    return handler(request, url);
  };

  return async (request) => {
    // Bun builds the URL from the Host header, which a client can make unparseable.
    if (!URL.canParse(request.url)) {
      return text("Bad request", 400);
    }
    const url = new URL(request.url);

    try {
      return await dispatch(request, url);
    } catch (error) {
      const { pathname } = url;
      log.error("{method} {pathname} failed: {error}", { method: request.method, pathname, error });
      return text("Internal server error", 500);
    }
  };
}
