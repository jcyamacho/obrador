import { uploadBodyCap } from "./limits.ts";

const HOST = "127.0.0.1";

// Traefik keeps idle connections to this server for 90 seconds. Bun's default
// of 10 would close one just as Traefik reuses it, and that request would fail
// with a 502. The timer measures inactivity, so a slow upload that keeps
// sending is not cut. An upload that waits for others to be re-encoded sends
// nothing for as long as they take, so this is the longest that Bun allows.
const IDLE_TIMEOUT_SECONDS = 255;

/**
 * The `Bun.serve` options of the media server. Bun's defaults listen on every
 * interface, take the port from `PORT`, accept 128 MB bodies and, outside
 * production, answer an error with a page that shows the stack: each of those
 * is set here on purpose.
 */
export function serveOptions(
  port: number,
  maxFileBytes: number,
  fetch: (request: Request) => Promise<Response>,
) {
  return {
    hostname: HOST,
    port,
    maxRequestBodySize: uploadBodyCap(maxFileBytes),
    idleTimeout: IDLE_TIMEOUT_SECONDS,
    development: false,
    fetch,
  } satisfies Bun.Serve.Options<undefined>;
}
