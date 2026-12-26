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

const absolutePath = z.string().startsWith("/", "must be an absolute path");

const nonEmpty = z.string().min(1);

// The private, carrier-grade NAT, link-local and loopback ranges, where a platform's own proxies
// connect from. No client on the internet has such an address.
const PRIVATE_NETWORKS = [
  "10.0.0.0/8",
  "172.16.0.0/12",
  "192.168.0.0/16",
  "100.64.0.0/10",
  "169.254.0.0/16",
  "127.0.0.0/8",
  "fc00::/7",
  "fe80::/10",
  "::1",
];

const network = z.union(
  [z.ipv4(), z.ipv6(), z.cidrv4(), z.cidrv6()],
  "must be IP addresses or CIDR ranges separated by commas, such as 10.0.0.0/8,203.0.113.7",
);

const networks = z
  .string()
  .transform((value) => value.split(",").map((entry) => entry.trim()))
  .pipe(z.array(network));

const headerName = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z0-9-]+$/, "must be the name of a header, such as X-Real-IP");

const schema = z
  .object({
    AUTH_DATABASE_URL: sqliteFileUrl,
    AUTH_SECRET: z.string().min(32, "must be at least 32 characters"),
    APP_HOST: host,
    AGENT_HOST: host,
    PREVIEW_HOST: host.optional(),
    SITE_NAME: z.string().trim().min(1).optional(),
    AUTH_PREVIEW_DATABASE_URL: sqliteFileUrl.optional(),
    AUTH_PREVIEW_SOCKET: absolutePath.optional(),
    COOKIE_DOMAIN: cookieDomain.optional(),
    TRUSTED_PROXIES: networks.default(PRIVATE_NETWORKS),
    CLIENT_IP_HEADER: headerName.default("x-forwarded-for"),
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
    requireTogether("PREVIEW_HOST", "AUTH_PREVIEW_DATABASE_URL");
    requireTogether("PREVIEW_HOST", "AUTH_PREVIEW_SOCKET");
    requireTogether("SMTP_URL", "MAIL_FROM");
    requireTogether("GITHUB_CLIENT_ID", "GITHUB_CLIENT_SECRET");
    requireTogether("GITHUB_CLIENT_SECRET", "GITHUB_CLIENT_ID");
    requireTogether("GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET");
    requireTogether("GOOGLE_CLIENT_SECRET", "GOOGLE_CLIENT_ID");

    // The accounts of the preview must never be the accounts of the website.
    if (value.AUTH_PREVIEW_DATABASE_URL === value.AUTH_DATABASE_URL) {
      context.addIssue({
        code: "custom",
        path: ["AUTH_PREVIEW_DATABASE_URL"],
        message: "must differ from AUTH_DATABASE_URL",
      });
    }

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

export type PreviewEnv = {
  /** PREVIEW_HOST without port. */
  host: string;
  /** Path of the SQLite file named by AUTH_PREVIEW_DATABASE_URL. */
  databasePath: string;
  /** Signs the cookies and the email links of the preview's accounts. */
  secret: string;
  /** Where the deployer reads and resets the test accounts. */
  socketPath: string;
};

export type OAuthCredentials = { clientId: string; clientSecret: string };

export type Env = {
  /** Path of the SQLite file named by AUTH_DATABASE_URL. */
  databasePath: string;
  secret: string;
  /** APP_HOST and AGENT_HOST without port: the hosts of the website's accounts. */
  hosts: string[];
  /** AGENT_HOST without port: the host of the agent and the deployer panel. */
  agentHost: string;
  /** Set when the installation has a preview. */
  preview: PreviewEnv | undefined;
  /** The name of the installation, if it has one of its own. */
  siteName: string | undefined;
  cookieDomain: string | undefined;
  /** Addresses and CIDR ranges of the proxies in front, which are never the client. */
  trustedProxies: string[];
  /** The header that carries the address of the client. */
  clientIpHeader: string;
  admin: { email: string; password: string };
  mail: { smtpUrl: string; from: string } | undefined;
  github: OAuthCredentials | undefined;
  google: OAuthCredentials | undefined;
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

function previewOf(value: z.infer<typeof schema>): PreviewEnv | undefined {
  const { AUTH_SECRET, PREVIEW_HOST, AUTH_PREVIEW_DATABASE_URL, AUTH_PREVIEW_SOCKET } = value;
  if (
    PREVIEW_HOST === undefined ||
    AUTH_PREVIEW_DATABASE_URL === undefined ||
    AUTH_PREVIEW_SOCKET === undefined
  ) {
    return undefined;
  }
  return {
    host: PREVIEW_HOST,
    databasePath: sqliteFilePath(AUTH_PREVIEW_DATABASE_URL),
    // Derived, so that neither set of accounts accepts what was signed for the other.
    secret: new Bun.CryptoHasher("sha256", AUTH_SECRET).update("preview-accounts").digest("hex"),
    socketPath: AUTH_PREVIEW_SOCKET,
  };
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
  const mail =
    value.SMTP_URL !== undefined && value.MAIL_FROM !== undefined
      ? { smtpUrl: value.SMTP_URL, from: value.MAIL_FROM }
      : undefined;

  return {
    databasePath: sqliteFilePath(value.AUTH_DATABASE_URL),
    secret: value.AUTH_SECRET,
    hosts: [value.APP_HOST, value.AGENT_HOST],
    agentHost: value.AGENT_HOST,
    preview: previewOf(value),
    siteName: value.SITE_NAME,
    cookieDomain: value.COOKIE_DOMAIN,
    trustedProxies: value.TRUSTED_PROXIES,
    clientIpHeader: value.CLIENT_IP_HEADER,
    admin: { email: value.ADMIN_EMAIL, password: value.ADMIN_PASSWORD },
    mail,
    github: oauth(value.GITHUB_CLIENT_ID, value.GITHUB_CLIENT_SECRET),
    google: oauth(value.GOOGLE_CLIENT_ID, value.GOOGLE_CLIENT_SECRET),
  };
}
