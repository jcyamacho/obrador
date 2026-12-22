import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { APIError, createAuthMiddleware } from "better-auth/api";
import { admin } from "better-auth/plugins/admin";
import { eq } from "drizzle-orm";
import type { Database } from "@/db/client.ts";
import { authTables } from "@/db/schema.ts";
import type { Env } from "@/env.ts";
import { moduleLogger } from "@/logging.ts";
import { allowedHostPatterns, type Proto } from "@/origin/hosts.ts";
import { isSameOriginPath } from "@/origin/redirect.ts";
import { type Mailer, resetPasswordMessage, verifyEmailMessage } from "./mail.ts";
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

const ADMIN_CREATE_USER_PATH = "/admin/create-user";
const CHANGE_PASSWORD_PATH = "/change-password";
const REQUEST_RESET_PATH = "/request-password-reset";
const RESET_LINK_PATH = "/reset-password/:token";

export type AuthDeps = {
  env: Env;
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
 * One Better Auth instance per scheme. Better Auth fixes the cookie `Secure`
 * flag and the `__Secure-` name prefix when it starts, but this server answers
 * plain HTTP on `*.localhost` and HTTPS behind a TLS terminator at the same
 * time, so the scheme of each request selects the instance.
 */
export function createAuthFor(proto: Proto, deps: AuthDeps) {
  const { env, mailer } = deps;

  const clearMustChangePassword = async (userId: string) => {
    const { user } = authTables;
    await deps.db.update(user).set({ mustChangePassword: false }).where(eq(user.id, userId));
  };

  return betterAuth({
    appName: "Obrador",
    secret: env.secret,
    basePath: BASE_PATH,
    baseURL: { allowedHosts: allowedHostPatterns(env.hosts), protocol: proto },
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
      // Explicit, because Better Auth otherwise skips the origin check whenever
      // NODE_ENV is "test", which `bun test` sets.
      disableOriginCheck: false,
      ...(env.cookieDomain === undefined
        ? {}
        : { crossSubDomainCookies: { enabled: true, domain: env.cookieDomain } }),
    },
    rateLimit: {
      enabled: true,
      // The app server and Traefik's forwardAuth look sessions up on every request,
      // from 127.0.0.1 and without a client address.
      customRules: { "/get-session": false },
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
            if (!isPublicSignup(context?.path)) {
              return;
            }
            const enabled = await deps.isSignupEnabled();
            if (!enabled) {
              throw new APIError("FORBIDDEN", {
                code: "SIGNUP_DISABLED",
                message: "Sign-up is closed on this site.",
              });
            }
          },
        },
      },
    },
    hooks: {
      before: createAuthMiddleware(async (context) => {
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

/** Looks up the user of the session cookie in `headers`, for the scheme the browser used. */
export type SessionLookup = (headers: Headers, proto: Proto) => Promise<SessionUser | null>;

export type AuthGateway = {
  /** Handles a request under `/_auth/api` for the scheme the browser used. */
  handle(request: Request, proto: Proto): Promise<Response>;
  getSessionUser: SessionLookup;
  /** The social providers that have credentials, in the order the pages show them. */
  providers: readonly Provider[];
};

export function createAuthGateway(deps: AuthDeps): AuthGateway {
  const instances = {
    http: createAuthFor("http", deps),
    https: createAuthFor("https", deps),
  };

  const githubProviders: Provider[] = deps.env.github === undefined ? [] : ["github"];
  const googleProviders: Provider[] = deps.env.google === undefined ? [] : ["google"];

  return {
    providers: [...githubProviders, ...googleProviders],
    handle(request, proto) {
      return instances[proto].handler(request);
    },
    async getSessionUser(headers, proto) {
      const result = await instances[proto].api.getSession({ headers });
      if (result === null) {
        return null;
      }
      return {
        id: result.user.id,
        email: result.user.email,
        role: result.user.role ?? null,
        mustChangePassword: result.user.mustChangePassword === true,
      };
    },
  };
}
