import { Duplex } from "node:stream";
import type { GateTransport } from "@/process/preview-gate.ts";

// One end of an in-memory connection. Like a socket, destroying one end closes the other.
class End extends Duplex {
  peer: End | null = null;

  override _read(): void {}

  override _write(chunk: Buffer, _encoding: string, done: () => void): void {
    this.peer?.push(chunk);
    done();
  }

  override _final(done: () => void): void {
    this.peer?.push(null);
    done();
  }

  override _destroy(error: Error | null, done: (error: Error | null) => void): void {
    done(error);
    if (this.peer !== null && !this.peer.destroyed) this.peer.destroy();
  }
}

function connection(): [End, End] {
  const near = new End();
  const far = new End();
  near.peer = far;
  far.peer = near;
  return [near, far];
}

export type Client = {
  write(text: string): void;
  // Resolves with the next chunk, or with null when the connection closes first.
  next(): Promise<string | null>;
  close(): void;
};

export type FakeNetwork = {
  transport: GateTransport;
  // The target answers every chunk with the same bytes while it is up.
  startTarget(): void;
  stopTarget(): void;
  targetConnections(): number;
  connect(): Client;
};

export function fakeNetwork(): FakeNetwork {
  let accept: ((client: Duplex) => void) | null = null;
  let targetUp = false;
  const targetEnds = new Set<End>();

  return {
    transport: {
      async listen(onClient) {
        accept = onClient;
        return async () => {
          accept = null;
        };
      },
      connect() {
        const [near, far] = connection();

        setImmediate(() => {
          if (!targetUp) {
            near.destroy(new Error("connect ECONNREFUSED"));
            return;
          }
          targetEnds.add(far);
          far.once("close", () => targetEnds.delete(far));
          far.pipe(far);
          near.emit("connect");
        });
        return near;
      },
    },

    startTarget() {
      targetUp = true;
    },
    stopTarget() {
      targetUp = false;
      for (const end of targetEnds) end.destroy();
    },
    targetConnections: () => targetEnds.size,

    connect() {
      const [near, far] = connection();
      const chunks: Array<string | null> = [];
      let waiting: ((chunk: string | null) => void) | null = null;

      const push = (chunk: string | null) => {
        if (waiting === null) chunks.push(chunk);
        else waiting(chunk);
        waiting = null;
      };
      near.on("data", (data: Buffer) => push(data.toString()));
      near.once("close", () => push(null));

      if (accept === null) {
        near.destroy();
      } else {
        far.pause();
        accept(far);
      }

      return {
        write: (text) => void near.write(text),
        next() {
          const ready = chunks.shift();
          if (ready !== undefined) return Promise.resolve(ready);
          return new Promise((resolve) => {
            waiting = resolve;
          });
        },
        close: () => void near.destroy(),
      };
    },
  };
}

export async function until(condition: () => boolean, timeoutMs = 2000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (!condition()) {
    if (Date.now() > deadline) throw new Error("the condition did not become true in time");
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
}

export function pause(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
