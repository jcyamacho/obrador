export type StoreName = "prod" | "dev";

export type Hosts = {
  /** APP_HOST without port. */
  app: string;
  /** PREVIEW_HOST without port, when the preview is configured. */
  preview: string | undefined;
};

export type RequestSite = {
  store: StoreName;
  /** The page origin as the browser sees it, port included: `https://app.example.com`. */
  origin: string;
};

const HOST_HEADER_PATTERN = /^([a-z0-9.-]+)(:\d{1,5})?$/;

/** Maps `X-Forwarded-Proto` to the scheme of the page, or null for an unknown value. */
function parseProto(value: string | null): "http" | "https" | null {
  if (value === null || value === "http") {
    return "http";
  }
  if (value === "https") {
    return "https";
  }
  return null;
}

/**
 * Which store a request uses, from `X-Forwarded-Host` compared without port:
 * the app host uses `prod` and the preview host `dev`. Any other host gets null
 * and is refused, so production and preview images never mix.
 */
export function resolveSite(headers: Headers, hosts: Hosts): RequestSite | null {
  const proto = parseProto(headers.get("x-forwarded-proto"));
  const host = headers.get("x-forwarded-host")?.trim().toLowerCase() ?? null;
  if (proto === null || host === null) {
    return null;
  }

  const hostname = HOST_HEADER_PATTERN.exec(host)?.[1];
  const store: StoreName | null =
    hostname === hosts.app ? "prod" : hostname === hosts.preview ? "dev" : null;
  if (hostname === undefined || store === null) {
    return null;
  }
  return { store, origin: `${proto}://${host}` };
}

/**
 * True when a state-changing request comes from a page of the same origin. A
 * browser always sends `Origin` on a POST or DELETE, so a missing one is refused.
 */
export function isSameOrigin(headers: Headers, site: RequestSite): boolean {
  const fetchSite = headers.get("sec-fetch-site");
  if (fetchSite !== null && fetchSite !== "same-origin") {
    return false;
  }
  return headers.get("origin")?.toLowerCase() === site.origin;
}
