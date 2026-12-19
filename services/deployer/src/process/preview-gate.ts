import { connect, createServer } from "node:net";
import type { Duplex } from "node:stream";

const HOST = "127.0.0.1";
const DEFAULT_RETRY_MS = 200;
const DEFAULT_START_TIMEOUT_MS = 120_000;
const DEFAULT_MAX_CONNECTIONS = 256;

// The two network operations of the gate, so that tests can run it without opening a port.
export type GateTransport = {
  // Accepts connections until the returned function is called. Clients arrive paused, so that
  // what they send waits until the target is connected.
  listen(accept: (client: Duplex) => void): Promise<() => Promise<void>>;
  // Opens a connection to the target. The result emits "connect" or "error".
  connect(): Duplex;
};

export function tcpTransport(port: number, targetPort: number): GateTransport {
  return {
    listen(accept) {
      const server = createServer({ pauseOnConnect: true }, accept);

      return new Promise((resolve, reject) => {
        server.once("error", reject);
        server.listen(port, HOST, () => {
          resolve(() => new Promise((closed) => server.close(() => closed())));
        });
      });
    },
    connect: () => connect({ port: targetPort, host: HOST }),
  };
}

export type PreviewGateOptions = {
  transport: GateTransport;
  idleMs: number;
  // Called for every accepted connection, also while the target already runs.
  wake(): void;
  // Called when no connection has been open for `idleMs`.
  sleep(): void;
  // How long a connection waits for the target to accept it.
  startTimeoutMs?: number;
  retryMs?: number;
  // The gate runs in the deployer, so the preview must not be able to exhaust its sockets.
  maxConnections?: number;
};

export interface PreviewGate {
  open(): Promise<void>;
  close(): Promise<void>;
  connections(): number;
}

// Accepts the preview's connections and relays their bytes to the dev server, which runs only
// while a connection is open. The bytes are never read: the gate works for HTTP and WebSockets
// alike, and the deployer parses nothing that agent-written code produced.
export function createPreviewGate(options: PreviewGateOptions): PreviewGate {
  const startTimeoutMs = options.startTimeoutMs ?? DEFAULT_START_TIMEOUT_MS;
  const retryMs = options.retryMs ?? DEFAULT_RETRY_MS;
  const maxConnections = options.maxConnections ?? DEFAULT_MAX_CONNECTIONS;
  const clients = new Set<Duplex>();
  let stopListening: (() => Promise<void>) | null = null;
  let idleTimer: ReturnType<typeof setTimeout> | null = null;

  function cancelIdle(): void {
    if (idleTimer !== null) clearTimeout(idleTimer);
    idleTimer = null;
  }

  function armIdle(): void {
    cancelIdle();
    idleTimer = setTimeout(() => {
      idleTimer = null;
      if (clients.size === 0) options.sleep();
    }, options.idleMs);
  }

  // The target refuses connections until the dev server listens, so the attempt is repeated.
  function relay(client: Duplex, deadline: number): void {
    if (client.destroyed) return;

    const upstream = options.transport.connect();
    let connected = false;

    upstream.once("connect", () => {
      connected = true;
      client.once("close", () => upstream.destroy());
      upstream.once("close", () => client.destroy());
      client.pipe(upstream);
      upstream.pipe(client);
    });
    upstream.on("error", () => {
      upstream.destroy();
      if (connected || Date.now() >= deadline) client.destroy();
      else setTimeout(() => relay(client, deadline), retryMs);
    });
  }

  function accept(client: Duplex): void {
    client.on("error", () => client.destroy());
    if (clients.size >= maxConnections) {
      client.destroy();
      return;
    }

    clients.add(client);
    cancelIdle();
    client.once("close", () => {
      clients.delete(client);
      if (clients.size === 0 && stopListening !== null) armIdle();
    });

    options.wake();
    relay(client, Date.now() + startTimeoutMs);
  }

  return {
    async open() {
      if (stopListening !== null) return;
      stopListening = await options.transport.listen(accept);
    },

    async close() {
      const stop = stopListening;
      if (stop === null) return;

      stopListening = null;
      cancelIdle();
      for (const client of clients) client.destroy();
      await stop();
    },

    connections: () => clients.size,
  };
}
