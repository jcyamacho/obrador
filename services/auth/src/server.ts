import { chmodSync, mkdirSync, rmSync } from "node:fs";
import { dirname } from "node:path";
import { MAX_BODY_BYTES } from "./app.ts";

const HOST = "127.0.0.1";

// The deployer, the media service and the website call the auth server at this
// address as written, so it is not configurable. See docs/auth-contract.md.
const PORT = 4100;

// Traefik keeps idle connections to this server for 90 seconds. Bun's default
// of 10 would close one just as Traefik reuses it, and that request would fail
// with a 502. No handler comes near this: the timer also runs during a request.
const IDLE_TIMEOUT_SECONDS = 120;

function plainText(message: string, status: number): Response {
  return new Response(`${message}\n`, {
    status,
    headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" },
  });
}

/**
 * The `Bun.serve` options of the auth server. Bun's defaults listen on every
 * interface, take the port from `PORT`, accept 128 MB bodies and, outside
 * production, answer an error with a page that shows the stack: each of those
 * is set here on purpose.
 */
export function serveOptions(
  handle: (request: Request) => Response | Promise<Response>,
  onError: (error: unknown) => void,
) {
  return {
    hostname: HOST,
    port: PORT,
    maxRequestBodySize: MAX_BODY_BYTES,
    idleTimeout: IDLE_TIMEOUT_SECONDS,
    development: false,
    fetch: handle,
    error(error: unknown): Response {
      onError(error);
      return plainText("Internal server error", 500);
    },
  } satisfies Bun.Serve.Options<undefined>;
}

/**
 * Serves `handle` on a Unix socket that only the user of this process can open. The socket's
 * directory must already keep every other user out, because a socket gets its mode only after it
 * exists.
 */
export function serveOnPrivateSocket(
  path: string,
  handle: (request: Request) => Response | Promise<Response>,
): Bun.Server<undefined> {
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  // A process that was killed leaves its socket behind, and the address is then taken.
  rmSync(path, { force: true });
  const server = Bun.serve({ unix: path, development: false, fetch: handle });
  chmodSync(path, 0o600);
  return server;
}
