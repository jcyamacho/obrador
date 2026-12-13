import { declaresTooLarge } from "./body.ts";
import { tooLargeResponse } from "./errors.ts";
import { uploadBodyCap } from "./limits.ts";

const HOST = "127.0.0.1";

// Traefik keeps idle connections to this server for 90 seconds. Bun's default
// of 10 would close one just as Traefik reuses it, and that request would fail
// with a 502. The timer measures inactivity, so a slow upload that keeps
// sending is not cut, and re-encoding the largest image takes seconds.
const IDLE_TIMEOUT_SECONDS = 120;

function plainText(message: string, status: number): Response {
  return new Response(`${message}\n`, {
    status,
    headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" },
  });
}

/**
 * The `Bun.serve` options of the media server. Bun's defaults listen on every
 * interface, take the port from `PORT`, accept 128 MB bodies and, outside
 * production, answer an error with a page that shows the stack: each of those
 * is set here on purpose.
 */
export function serveOptions(
  port: number,
  maxFileBytes: number,
  handle: (request: Request) => Promise<Response>,
  onError: (error: unknown) => void,
) {
  const bodyCap = uploadBodyCap(maxFileBytes);
  return {
    hostname: HOST,
    port,
    maxRequestBodySize: bodyCap,
    idleTimeout: IDLE_TIMEOUT_SECONDS,
    development: false,
    async fetch(request: Request): Promise<Response> {
      // `maxRequestBodySize` is what bounds the body, whatever its framing.
      // This answers 413 for a declared length without reading any of it.
      if (declaresTooLarge(request.headers, bodyCap)) {
        return tooLargeResponse(maxFileBytes);
      }
      return handle(request);
    },
    error(error: unknown): Response {
      onError(error);
      return plainText("Internal server error", 500);
    },
  } satisfies Bun.Serve.Options<undefined>;
}
