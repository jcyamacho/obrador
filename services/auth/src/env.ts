import { fileURLToPath } from "node:url";
import { z } from "zod";

const HOST_PATTERN = /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)*$/;

// A host may be given with a port (`app.localhost:8080`). Only the name
// identifies the host, as in Traefik's `Host()` rule, so the port is dropped.
const host = z
  .string()
  .trim()
  .toLowerCase()
  .transform((value) => value.replace(/:\d{1,5}$/, ""))
  .refine((value) => HOST_PATTERN.test(value), "must be a host name such as app.example.com");

const cookieDomain = z
  .string()
  .trim()
  .toLowerCase()
  .transform((value) => value.replace(/^\./, ""))
  .refine((value) => HOST_PATTERN.test(value), "must be a domain name such as example.com");

function urlWithProtocol(protocols: readonly string[]) {
  return z.string().refine(
    (value) => {
      if (!URL.canParse(value)) {
        return false;
      }
      const url = new URL(value);
      return protocols.includes(url.protocol);
    },
    `must be a URL that starts with ${protocols.map((protocol) => `${protocol}//`).join(" or ")}`,
  );
}

// A local SQLite file. Refused: an in-memory database, which would lose every
// account at restart, and a host other than localhost, which SQLite cannot open.
const sqliteFileUrl = z
  .string()
  .refine(
    (value) =>
      /^file:[^?#]+$/.test(value) &&
      !value.startsWith("file::memory:") &&
      !/^file:\/\/(?!\/|localhost\/)/.test(value),
    "must be a file: URL such as file:/data/db/auth/auth.db",
  );

/** The path in a `file:` URL. Without a leading slash it is a relative path. */
function sqliteFilePath(url: string): string {
  const rest = url.slice("file:".length);
  return rest.startsWith("/") ? fileURLToPath(url) : rest;
}

const nonEmpty = z.string().min(1);

const schema = z
  .object({
    AUTH_DATABASE_URL: sqliteFileUrl,
    AUTH_SECRET: z.string().min(32, "must be at least 32 characters"),
    APP_HOST: host,
    AGENT_HOST: host,
    PREVIEW_HOST: host.optional(),
    COOKIE_DOMAIN: cookieDomain.optional(),
    ADMIN_EMAIL: z.email("must be an email address").toLowerCase(),
    // Same limits as Better Auth's password policy, so the first sign-in cannot be rejected.
    ADMIN_PASSWORD: z
      .string()
      .min(8, "must be at least 8 characters")
      .max(128, "must be at most 128 characters"),
    SMTP_URL: urlWithProtocol(["smtp:", "smtps:"]).optional(),
    MAIL_FROM: nonEmpty.optional(),
    GITHUB_CLIENT_ID: nonEmpty.optional(),
    GITHUB_CLIENT_SECRET: nonEmpty.optional(),
    GOOGLE_CLIENT_ID: nonEmpty.optional(),
    GOOGLE_CLIENT_SECRET: nonEmpty.optional(),
    AUTH_PORT: z.coerce
      .number("must be a port number")
      .int("must be a port number")
      .min(1, "must be a port number")
      .max(65535, "must be a port number")
      .default(4100),
  })
  .superRefine((value, context) => {
    const requireTogether = (present: keyof typeof value, missing: keyof typeof value) => {
      if (value[present] !== undefined && value[missing] === undefined) {
        context.addIssue({
          code: "custom",
          path: [missing],
          message: `is required when ${present} is set`,
        });
      }
    };
    requireTogether("SMTP_URL", "MAIL_FROM");
    requireTogether("GITHUB_CLIENT_ID", "GITHUB_CLIENT_SECRET");
    requireTogether("GITHUB_CLIENT_SECRET", "GITHUB_CLIENT_ID");
    requireTogether("GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET");
    requireTogether("GOOGLE_CLIENT_SECRET", "GOOGLE_CLIENT_ID");

    // Traefik sends each host to a different part of the installation, so two
    // variables that name the same host would leave one part unreachable.
    const hostVariables = ["APP_HOST", "AGENT_HOST", "PREVIEW_HOST"] as const;
    const seen = new Map<string, string>();
    for (const name of hostVariables) {
      const hostName = value[name];
      if (hostName === undefined) {
        continue;
      }
      const other = seen.get(hostName);
      if (other !== undefined) {
        context.addIssue({ code: "custom", path: [name], message: `must differ from ${other}` });
      }
      seen.set(hostName, name);
    }

    // A browser drops a cookie whose Domain does not cover the host that sets it,
    // so a mismatch would break sign-in on that host without any error.
    const domain = value.COOKIE_DOMAIN;
    if (domain !== undefined) {
      for (const name of hostVariables) {
        const hostName = value[name];
        const covered =
          hostName === undefined || hostName === domain || hostName.endsWith(`.${domain}`);
        if (!covered) {
          context.addIssue({
            code: "custom",
            path: ["COOKIE_DOMAIN"],
            message: `must be a parent domain of ${name}`,
          });
        }
      }
    }
  });

export type OAuthCredentials = { clientId: string; clientSecret: string };

export type Env = {
  /** Path of the SQLite file named by AUTH_DATABASE_URL. */
  databasePath: string;
  secret: string;
  /** Host names without port: app, agent and, when set, preview. */
  hosts: string[];
  /** AGENT_HOST without port: the host of the agent and the deployer panel. */
  agentHost: string;
  cookieDomain: string | undefined;
  admin: { email: string; password: string };
  mail: { smtpUrl: string; from: string } | undefined;
  github: OAuthCredentials | undefined;
  google: OAuthCredentials | undefined;
  port: number;
};

export class EnvError extends Error {}

type EnvSource = Record<string, string | undefined>;

function oauth(
  clientId: string | undefined,
  clientSecret: string | undefined,
): OAuthCredentials | undefined {
  if (clientId === undefined || clientSecret === undefined) {
    return undefined;
  }
  return { clientId, clientSecret };
}

/**
 * Validates the environment. The error message names each invalid variable and
 * never includes a value, because several of them are secrets.
 */
export function parseEnv(source: EnvSource): Env {
  // Compose passes an unset `${VAR}` as an empty string; treat it as absent.
  const names = Object.keys(schema.shape);
  const present = names.filter((name) => source[name] !== undefined && source[name] !== "");
  const input = Object.fromEntries(present.map((name) => [name, source[name]]));

  const result = schema.safeParse(input);
  if (!result.success) {
    const lines = result.error.issues.map((issue) => {
      const name = String(issue.path[0] ?? "environment");
      const missing = issue.code === "invalid_type" && !present.includes(name);
      const reason = missing ? "is required" : issue.message;
      return `  ${name}: ${reason}`;
    });
    const unique = [...new Set(lines)];
    throw new EnvError(`Invalid environment for the auth server:\n${unique.join("\n")}`);
  }

  const value = result.data;
  const previewHosts = value.PREVIEW_HOST === undefined ? [] : [value.PREVIEW_HOST];
  const mail =
    value.SMTP_URL !== undefined && value.MAIL_FROM !== undefined
      ? { smtpUrl: value.SMTP_URL, from: value.MAIL_FROM }
      : undefined;

  return {
    databasePath: sqliteFilePath(value.AUTH_DATABASE_URL),
    secret: value.AUTH_SECRET,
    hosts: [value.APP_HOST, value.AGENT_HOST, ...previewHosts],
    agentHost: value.AGENT_HOST,
    cookieDomain: value.COOKIE_DOMAIN,
    admin: { email: value.ADMIN_EMAIL, password: value.ADMIN_PASSWORD },
    mail,
    github: oauth(value.GITHUB_CLIENT_ID, value.GITHUB_CLIENT_SECRET),
    google: oauth(value.GOOGLE_CLIENT_ID, value.GOOGLE_CLIENT_SECRET),
    port: value.AUTH_PORT,
  };
}
