import type { RequestOrigin } from "./hosts.ts";

/**
 * True when a state-changing request was sent by a page of the same origin.
 * A browser always sends `Origin` on a POST, so a missing header is rejected too.
 * `hono/csrf` is weaker here: it checks only form content types, and either
 * header alone satisfies it.
 */
export function isSameOriginRequest(headers: Headers, origin: RequestOrigin): boolean {
  const fetchSite = headers.get("sec-fetch-site");
  if (fetchSite !== null && fetchSite !== "same-origin") {
    return false;
  }
  return headers.get("origin")?.toLowerCase() === origin.origin;
}
