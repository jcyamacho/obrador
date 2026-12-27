import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { APIError, createAuthMiddleware, getSessionFromCtx } from "better-auth/api";
import { admin } from "better-auth/plugins/admin";
import { eq } from "drizzle-orm";
import type { Database } from "@/db/client.ts";
import { authTables } from "@/db/schema.ts";
import type { Env } from "@/env.ts";
import { moduleLogger } from "@/logging.ts";
import {
  allowedHostPatterns,
  type Proto,
  type RequestOrigin,
  resolveOrigin,
} from "@/origin/hosts.ts";
import { isSameOriginPath } from "@/origin/redirect.ts";
import {
  existingAccountMessage,
  type Mailer,
  resetPasswordMessage,
  verifyEmailMessage,
} from "./mail.ts";
import { ADMIN_ROLE, USER_ROLE } from "./roles.ts";

const log = moduleLogger("better-auth");

export const BASE_PATH = "/_auth/api";

/** A social sign-in provider that this installation may offer. */
export type Provider = "github" | "google";

/** The signed-in user as the rest of the server sees it. */
export type SessionUser = {
  id: string;
  email: string;
  role: string | null;
  mustChangePassword: boolean;
};

/** An open session and the user it belongs to. */
export type UserSession = { id: string; user: SessionUser };

const PREVIEW_COOKIE_PREFIX = "obrador-preview";

/** The longest that browsers keep a cookie: 400 days. */
const SESSION_COOKIE_SECONDS = 400 * 24 * 60 * 60;

const ADMIN_PATHS = "/admin/";
const ADMIN_CREATE_USER_PATH = "/admin/create-user";
const CHANGE_PASSWORD_PATH = "/change-password";
const EMAIL_SIGNUP_PATH = "/sign-up/email";
const REQUEST_RESET_PATH = "/request-password-reset";
const RESET_LINK_PATH = "/reset-password/:token";

/**
 * Which accounts these are: the website's, which also open the agent and the panel, or the
 * preview's, which open nothing outside the preview.
 */
export type AccountScope = "website" | "preview";

export type AuthDeps = {
  scope: AccountScope;
  /** The hosts where these accounts sign in. A request from a page of any other host is refused. */
  hosts: readonly string[];
  /** Signs the cookies and the email links of these accounts. */
  secret: string;
  env: Pick<Env, "cookieDomain" | "trustedProxies" | "clientIpHeader" | "github" | "google">;
  db: Database;
  mailer: Mailer | undefined;
  isSignupEnabled: () => Promise<boolean>;
};

/**
 * True when a user is being created by a visitor (email sign-up or first social
 * sign-in) and not by an admin through the Admin plugin or by server code,
 * which runs outside any endpoint and so has no path.
 */
export function isPublicSignup(endpointPath: string | undefined): boolean {
  return endpointPath !== undefined && endpointPath !== ADMIN_CREATE_USER_PATH;
}

/** The id of the user in a successful `/change-password` result, else null. */
export function changedPasswordUserId(returned: unknown): string | null {
  if (returned instanceof Error || typeof returned !== "object" || returned === null) {
    return null;
  }
  const user: unknown = "user" in returned ? returned.user : null;
  if (typeof user !== "object" || user === null || !("id" in user)) {
    return null;
  }
  return typeof user.id === "string" ? user.id : null;
}

function field(source: unknown, name: string): unknown {
  return typeof source === "object" && source !== null && name in source
    ? Object.getOwnPropertyDescriptor(source, name)?.value
    : undefined;
}

/**
 * The page a password reset link sends the user to, when the request names
 * one: `redirectTo` when the link is requested, `callbackURL` when the emailed
 * link is opened.
 */
export function resetLinkTarget(endpointPath: string, body: unknown, query: unknown): unknown {
  if (endpointPath === REQUEST_RESET_PATH) {
    return field(body, "redirectTo");
  }
  if (endpointPath === RESET_LINK_PATH) {
    return field(query, "callbackURL");
  }
  return undefined;
}

export function isUnchangedPassword(body: unknown): boolean {
  if (typeof body !== "object" || body === null) {
    return false;
  }
  const current: unknown = "currentPassword" in body ? body.currentPassword : undefined;
  const next: unknown = "newPassword" in body ? body.newPassword : undefined;
  return typeof current === "string" && current === next;
}

function sendInBackground(mailer: Mailer, message: Parameters<Mailer["send"]>[0]): void {
  // Not awaited: the response time must not reveal whether an address has an account.
  mailer.send(message).catch((error: unknown) => {
    log.error("Could not send the email {subject}: {error}", { subject: message.subject, error });
  });
}

/**
 * The preview's cookie has its own name and never leaves the preview host, so a person can sign in
 * and out of the website there without touching the session with which they use the other hosts.
 *
 * A cookie for a parent domain has the domain in its name. A browser keeps it apart from a cookie
 * of one host, and sends both when they have the same name. So after a change of `COOKIE_DOMAIN`,
 * an old cookie would hide each new sign-in.
 */
function cookieOptions(scope: AccountScope, cookieDomain: string | undefined) {
  if (scope === "preview") {
    return { cookiePrefix: PREVIEW_COOKIE_PREFIX };
  }
  if (cookieDomain === undefined) {
    return {};
  }
  return {
    cookiePrefix: `obrador.${cookieDomain}`,
    crossSubDomainCookies: { enabled: true, domain: cookieDomain },
  };
}

/**
 * Makes the browser keep the session cookie for as long as it can. The session in the database
 * decides when a sign-in ends, and each use extends it to 7 days. Better Auth gives the cookie the
 * same 7 days and renews both together, but the website's server and Traefik look sessions up
 * without passing a new cookie on to the browser. A cookie that the user asked not to keep has no
 * `Max-Age`, and one that is being deleted has 0. Both stay as they are.
 */
export function withLastingCookie(response: Response, cookieName: string): Response {
  const cookies = response.headers.getSetCookie();
  if (!cookies.some((cookie) => cookie.startsWith(`${cookieName}=`))) {
    return response;
  }

  const headers = new Headers(response.headers);
  headers.delete("set-cookie");
  for (const cookie of cookies) {
    const lasting = cookie.replace(/; Max-Age=[1-9]\d*/i, `; Max-Age=${SESSION_COOKIE_SECONDS}`);
    headers.append("set-cookie", cookie.startsWith(`${cookieName}=`) ? lasting : cookie);
  }
  const { status, statusText } = response;
  return new Response(response.body, { status, statusText, headers });
}

/** How often one client address can call an endpoint, where Better Auth's own limit does not fit. */
function rateLimitRules(scope: AccountScope) {
  // The app server and Traefik's forwardAuth look sessions up on every request,
  // from 127.0.0.1 and without a client address.
  const everyScope = { "/get-session": false } as const;

  // Whoever tests the website signs in with one account after another. These accounts open nothing
  // outside the preview, so guessing a password gains little.
  return scope === "preview"
    ? { ...everyScope, "/sign-in/email": { window: 10, max: 30 } }
    : everyScope;
}

/**
 * One Better Auth instance per scheme. Better Auth fixes the cookie names, the `Secure` flag and
 * the `__Secure-` name prefix when it starts, but this server answers plain HTTP on `*.localhost`
 * and HTTPS behind a TLS terminator at the same time. So the scheme of each request selects the
 * instance.
 */
export function createAuthFor(proto: Proto, deps: AuthDeps) {
  const { env, mailer } = deps;

  const clearMustChangePassword = async (userId: string) => {
    const { user } = authTables;
    await deps.db.update(user).set({ mustChangePassword: false }).where(eq(user.id, userId));
  };

  const requireOpenSignup = async () => {
    const enabled = await deps.isSignupEnabled();
    if (!enabled) {
      throw new APIError("FORBIDDEN", {
        code: "SIGNUP_DISABLED",
        message: "Sign-up is closed on this site.",
      });
    }
  };

  return betterAuth({
    appName: "Obrador",
    secret: deps.secret,
    basePath: BASE_PATH,
    baseURL: { allowedHosts: allowedHostPatterns(deps.hosts), protocol: proto },
    database: drizzleAdapter(deps.db, { provider: "sqlite", schema: authTables }),
    telemetry: { enabled: false },
    logger: {
      level: "info",
      log(level, message, ...details) {
        const method = level === "warn" ? "warning" : level;
        // LogTape reads braces as placeholders; Better Auth's text must print as is.
        const template = message.replaceAll("{", "{{").replaceAll("}", "}}");
        if (details.length === 0) {
          log[method](template);
          return;
        }
        log[method](`${template} {details}`, { details });
      },
    },
    advanced: {
      // Traefik is the only client and it sets X-Forwarded-Host and X-Forwarded-Proto.
      trustedProxyHeaders: true,
      // Traefik appends the address of the proxy in front to X-Forwarded-For. Better Auth
      // ignores a chain whose proxies it does not know, and would then count every client
      // against one shared rate limit.
      ipAddress: {
        ipAddressHeaders: [env.clientIpHeader],
        trustedProxies: env.trustedProxies,
      },
      // Explicit, because Better Auth otherwise skips the origin check whenever
      // NODE_ENV is "test", which `bun test` sets.
      disableOriginCheck: false,
      ...cookieOptions(deps.scope, env.cookieDomain),
    },
    rateLimit: {
      enabled: true,
      customRules: rateLimitRules(deps.scope),
    },
    emailAndPassword: {
      enabled: true,
      requireEmailVerification: mailer !== undefined,
      revokeSessionsOnPasswordReset: true,
      onPasswordReset: async ({ user }) => {
        await clearMustChangePassword(user.id);
      },
      ...(mailer === undefined
        ? {}
        : {
            sendResetPassword: async ({ user, url }) => {
              sendInBackground(mailer, resetPasswordMessage(user.email, url));
            },
            // The answer to the visitor is the same as for a new address, so that it does not
            // reveal who has an account. Only the owner of the address learns it.
            onExistingUserSignUp: async ({ user }, request) => {
              const origin = request && resolveOrigin(request.headers, deps.hosts);
              if (origin) {
                const signInUrl = `${origin.origin}/_auth/login`;
                sendInBackground(mailer, existingAccountMessage(user.email, signInUrl));
              }
            },
          }),
    },
    ...(mailer === undefined
      ? {}
      : {
          emailVerification: {
            sendOnSignUp: true,
            sendOnSignIn: true,
            autoSignInAfterVerification: true,
            sendVerificationEmail: async ({ user, url }) => {
              sendInBackground(mailer, verifyEmailMessage(user.email, url));
            },
          },
        }),
    socialProviders: {
      ...(env.github === undefined ? {} : { github: env.github }),
      ...(env.google === undefined ? {} : { google: env.google }),
    },
    user: {
      additionalFields: {
        mustChangePassword: {
          type: "boolean",
          required: false,
          defaultValue: false,
          input: false,
        },
      },
    },
    plugins: [
      admin({
        defaultRole: USER_ROLE,
        adminRoles: [ADMIN_ROLE],
        bannedUserMessage: "This account is blocked. Contact an administrator of this site.",
      }),
    ],
    databaseHooks: {
      user: {
        create: {
          before: async (_user, context) => {
            if (isPublicSignup(context?.path)) {
              await requireOpenSignup();
            }
          },
        },
      },
    },
    hooks: {
      before: createAuthMiddleware(async (context) => {
        // The database hook also refuses this sign-up, but with a mailer Better Auth turns that
        // refusal into the answer for a new account.
        if (context.path === EMAIL_SIGNUP_PATH) {
          await requireOpenSignup();
        }
        // Better Auth accepts any trusted origin here, which includes the other
        // configured hosts. The reset page must be on the host of the request.
        const target = resetLinkTarget(context.path, context.body, context.query);
        if (typeof target === "string" && !isSameOriginPath(target)) {
          throw new APIError("BAD_REQUEST", {
            code: "INVALID_REDIRECT",
            message: "The reset page must be a path on this site, such as /reset-password.",
          });
        }
        if (context.path === CHANGE_PASSWORD_PATH && isUnchangedPassword(context.body)) {
          throw new APIError("BAD_REQUEST", {
            code: "PASSWORD_UNCHANGED",
            message: "The new password must be different from the current one.",
          });
        }
        if (context.path.startsWith(ADMIN_PATHS)) {
          const session = await getSessionFromCtx(context);
          if (session?.user.mustChangePassword === true) {
            throw new APIError("FORBIDDEN", {
              code: "PASSWORD_CHANGE_REQUIRED",
              message: "Change your password first.",
            });
          }
        }
      }),
      after: createAuthMiddleware(async (context) => {
        if (context.path !== CHANGE_PASSWORD_PATH) {
          return;
        }
        const userId = changedPasswordUserId(context.context.returned);
        if (userId !== null) {
          await clearMustChangePassword(userId);
        }
      }),
    },
  });
}

/** Looks up the user of the session cookie in `headers`, for the origin the browser used. */
export type SessionLookup = (
  headers: Headers,
  origin: RequestOrigin,
) => Promise<SessionUser | null>;

export type AuthGateway = {
  /** Handles a request under `/_auth/api` for the origin the browser used. */
  handle(request: Request, origin: RequestOrigin): Promise<Response>;
  getSession(headers: Headers, origin: RequestOrigin): Promise<UserSession | null>;
  getSessionUser: SessionLookup;
  /** The social providers that have credentials, in the order the pages show them. */
  providers: readonly Provider[];
};

export function createAuthGateway(deps: AuthDeps): AuthGateway {
  const instances = { http: createAuthFor("http", deps), https: createAuthFor("https", deps) };

  const getSession: AuthGateway["getSession"] = async (headers, origin) => {
    const result = await instances[origin.proto].api.getSession({ headers });
    if (result === null) {
      return null;
    }
    const user = {
      id: result.user.id,
      email: result.user.email,
      role: result.user.role ?? null,
      mustChangePassword: result.user.mustChangePassword === true,
    };
    return { id: result.session.id, user };
  };

  const githubProviders: Provider[] = deps.env.github === undefined ? [] : ["github"];
  const googleProviders: Provider[] = deps.env.google === undefined ? [] : ["google"];

  return {
    providers: [...githubProviders, ...googleProviders],
    async handle(request, origin) {
      const instance = instances[origin.proto];
      const { authCookies } = await instance.$context;
      const response = await instance.handler(request);
      return withLastingCookie(response, authCookies.sessionToken.name);
    },
    getSession,
    async getSessionUser(headers, origin) {
      const session = await getSession(headers, origin);
      return session?.user ?? null;
    },
  };
}
