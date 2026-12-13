import { isAbsolute } from "node:path";
import { z } from "zod";
import { DEFAULT_LIMITS, type Limits, MB } from "./limits.ts";

const HOST_PATTERN = /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)*$/;

// A host may be given with a port (`app.localhost:8080`). Only the name
// identifies the host, as in Traefik's `Host()` rule, so the port is dropped.
const host = z
  .string()
  .trim()
  .toLowerCase()
  .transform((value) => value.replace(/:\d{1,5}$/, ""))
  .refine((value) => HOST_PATTERN.test(value), "must be a host name such as app.example.com");

// Bun holds a whole upload in memory while it is read, so the file limit has a ceiling.
const MAX_FILE_MB_CEILING = 1024;

function megabytes(max: number, fallbackBytes: number) {
  const message = `must be a whole number of megabytes from 1 to ${max}`;
  return z.coerce
    .number(message)
    .int(message)
    .min(1, message)
    .max(max, message)
    .default(fallbackBytes / MB);
}

const schema = z
  .object({
    APP_HOST: host,
    PREVIEW_HOST: host.optional(),
    MEDIA_DIR: z
      .string()
      .refine((value) => isAbsolute(value), "must be an absolute path such as /data/media")
      .default("/data/media"),
    MEDIA_PORT: z.coerce
      .number("must be a port number")
      .int("must be a port number")
      .min(1, "must be a port number")
      .max(65535, "must be a port number")
      .default(4400),
    MEDIA_MAX_FILE_MB: megabytes(MAX_FILE_MB_CEILING, DEFAULT_LIMITS.maxFileBytes),
    MEDIA_USER_QUOTA_MB: megabytes(Number.MAX_SAFE_INTEGER / MB, DEFAULT_LIMITS.userQuotaBytes),
    MEDIA_ADMIN_QUOTA_MB: megabytes(Number.MAX_SAFE_INTEGER / MB, DEFAULT_LIMITS.adminQuotaBytes),
  })
  .refine((value) => value.PREVIEW_HOST !== value.APP_HOST, {
    path: ["PREVIEW_HOST"],
    message: "must differ from APP_HOST, or preview uploads would land in production",
  });

export type Env = {
  appHost: string;
  previewHost: string | undefined;
  mediaDir: string;
  port: number;
  limits: Limits;
};

export class EnvError extends Error {}

type EnvSource = Record<string, string | undefined>;

/** Validates the environment. The error message names each invalid variable. */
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
    throw new EnvError(`Invalid environment for the media server:\n${unique.join("\n")}`);
  }

  const value = result.data;
  return {
    appHost: value.APP_HOST,
    previewHost: value.PREVIEW_HOST,
    mediaDir: value.MEDIA_DIR,
    port: value.MEDIA_PORT,
    limits: {
      maxFileBytes: value.MEDIA_MAX_FILE_MB * MB,
      userQuotaBytes: value.MEDIA_USER_QUOTA_MB * MB,
      adminQuotaBytes: value.MEDIA_ADMIN_QUOTA_MB * MB,
    },
  };
}
