import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { env } from "@/env";
import { callerHeaders } from "@/server/caller-headers.server";

// `recoveryEnabled` says whether the auth server can send password reset emails.
const settingsSchema = z.object({
  signupEnabled: z.boolean(),
  recoveryEnabled: z.boolean().default(false),
});

const requestTimeoutMs = 5000;

/**
 * Public settings of the auth server. Read on the server so the first render already has them. The
 * preview has settings of its own, so the request names the host that the visitor is on.
 */
export const getAuthSettings = createServerFn({ method: "GET" }).handler(async () => {
  const url = new URL("/_auth/settings", env.AUTH_INTERNAL_URL);
  const response = await fetch(url, {
    headers: callerHeaders(),
    signal: AbortSignal.timeout(requestTimeoutMs),
  });

  if (!response.ok) {
    throw new Error(`The auth server answered ${response.status} to the settings request.`);
  }

  const body: unknown = await response.json();
  return settingsSchema.parse(body);
});
