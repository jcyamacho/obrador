import type { IncomingMessage, ServerResponse } from "node:http";
import { Readable } from "node:stream";
import { errorMessage, moduleLogger } from "./logging.ts";

export type Handler = (request: Request) => Promise<Response>;

const MAX_BODY_BYTES = 1024 * 1024;
const log = moduleLogger("http");

export function json(body: unknown, status = 200): Response {
  return new Response(`${JSON.stringify(body)}\n`, {
    status,
    headers: { "content-type": "application/json; charset=utf-8" },
  });
}

async function* limitedBody(incoming: IncomingMessage): AsyncGenerator<Buffer> {
  let total = 0;
  for await (const chunk of incoming) {
    const bytes = typeof chunk === "string" ? Buffer.from(chunk) : (chunk as Buffer);
    total += bytes.length;
    if (total > MAX_BODY_BYTES) throw new Error("Request body too large.");
    yield bytes;
  }
}

function toRequest(incoming: IncomingMessage): Request {
  // A request target that starts with `//` would otherwise be read as a host name.
  const target = (incoming.url ?? "/").replace(/^\/+/, "/");
  // The base is fixed: handlers read the Host header themselves, and a client-chosen header
  // must not be able to make this throw.
  const url = new URL(target, "http://localhost");
  const headers = new Headers();
  for (const [name, value] of Object.entries(incoming.headers)) {
    if (value !== undefined) headers.set(name, Array.isArray(value) ? value.join(", ") : value);
  }

  const method = incoming.method ?? "GET";
  const hasBody = method !== "GET" && method !== "HEAD";
  if (!hasBody) return new Request(url, { method, headers });

  const limited = Readable.from(limitedBody(incoming));
  const body = Readable.toWeb(limited) as unknown as ReadableStream<Uint8Array>;
  return new Request(url, { method, headers, body, duplex: "half" } as RequestInit);
}

async function send(response: Response, outgoing: ServerResponse): Promise<void> {
  outgoing.writeHead(response.status, Object.fromEntries(response.headers));
  if (response.body === null) {
    outgoing.end();
    return;
  }

  // A client that disconnects must not stop the work behind a streamed response.
  const reader = response.body.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (!outgoing.destroyed) outgoing.write(value);
  }
  outgoing.end();
}

export function toNodeListener(handler: Handler) {
  return (incoming: IncomingMessage, outgoing: ServerResponse): void => {
    const declared = Number(incoming.headers["content-length"] ?? 0);
    if (declared > MAX_BODY_BYTES) {
      outgoing.writeHead(413).end("Request body too large.\n");
      return;
    }

    Promise.resolve()
      .then(() => handler(toRequest(incoming)))
      .then((response) => send(response, outgoing))
      .catch((error) => {
        log.error("Request {method} {url} failed: {message}", {
          method: incoming.method,
          url: incoming.url,
          message: errorMessage(error),
        });
        if (!outgoing.headersSent) outgoing.writeHead(500);
        outgoing.end("Internal error.\n");
      });
  };
}
