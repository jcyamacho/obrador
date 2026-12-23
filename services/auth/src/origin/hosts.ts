export type Proto = "http" | "https";

export type RequestOrigin = {
  proto: Proto;
  /** Host as the browser sent it, with the port when there is one. */
  host: string;
  origin: string;
};

const HOST_HEADER_PATTERN = /^([a-z0-9.-]+)(:\d{1,5})?$/;

/**
 * Maps `X-Forwarded-Proto` to the scheme of the page. Traefik reports `ws` and
 * `wss` for WebSocket upgrades. Returns null for any other value.
 */
export function parseProto(value: string | null): Proto | null {
  if (value === null || value === "http" || value === "ws") {
    return "http";
  }
  if (value === "https" || value === "wss") {
    return "https";
  }
  return null;
}

/** The host name of a `Host` header value, without the port, or null when malformed. */
export function hostnameOf(host: string): string | null {
  const match = HOST_HEADER_PATTERN.exec(host.toLowerCase());
  return match?.[1] ?? null;
}

/**
 * The origin of another host of the installation. Every host is behind the same proxy, so the
 * other host has the scheme and the port of the request.
 */
export function siblingOrigin(origin: RequestOrigin, hostname: string): string {
  const port = HOST_HEADER_PATTERN.exec(origin.host)?.[2] ?? "";
  return `${origin.proto}://${hostname}${port}`;
}

export function isConfiguredHost(host: string, hosts: readonly string[]): boolean {
  const hostname = hostnameOf(host);
  return hostname !== null && hosts.includes(hostname);
}

/**
 * The public origin of a request that came through Traefik, or null when the
 * forwarded host is not one of the configured hosts. Traefik is the only
 * client, so the forwarded headers are trusted, but any `Host` reaches the
 * `/_auth` router: the allowlist is what stops a forged host from ending up in
 * a redirect or an email link.
 */
export function resolveOrigin(headers: Headers, hosts: readonly string[]): RequestOrigin | null {
  const proto = parseProto(headers.get("x-forwarded-proto"));
  const rawHost = headers.get("x-forwarded-host") ?? headers.get("host");
  if (proto === null || rawHost === null) {
    return null;
  }

  const host = rawHost.toLowerCase();
  if (!isConfiguredHost(host, hosts)) {
    return null;
  }

  return { proto, host, origin: `${proto}://${host}` };
}

/** Patterns for Better Auth's `allowedHosts`: each host, with or without a port. */
export function allowedHostPatterns(hosts: readonly string[]): string[] {
  return hosts.flatMap((host) => [host, `${host}:*`]);
}
