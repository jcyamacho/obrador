import { getRequestHeaders } from "@tanstack/react-start/server";
import { env } from "@/env";
import { directRequestHost, sessionLookupHeaders } from "@/lib/session";

/**
 * Headers that present a call to the auth server or the media service as the request being
 * handled: the caller's cookie and the public host. Works only while a request is handled.
 */
export function callerHeaders(): Headers {
  return sessionLookupHeaders(getRequestHeaders(), directRequestHost(env));
}
