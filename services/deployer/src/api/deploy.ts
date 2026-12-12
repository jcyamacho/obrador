import type { SocketOperations } from "../deployer.ts";
import type { DeployEvent } from "../pipeline/context.ts";

// Streams one JSON event per line while the deploy runs. The deploy continues if the client goes
// away.
export function deployRoute(operations: SocketOperations, caller: string): Response {
  const encoder = new TextEncoder();
  let open = true;

  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      const emit = (event: DeployEvent) => {
        if (open) controller.enqueue(encoder.encode(`${JSON.stringify(event)}\n`));
      };
      const close = () => {
        if (open) controller.close();
        open = false;
      };
      operations.deploy(caller, emit).then(close, close);
    },
    cancel() {
      open = false;
    },
  });

  return new Response(body, { headers: { "content-type": "application/x-ndjson; charset=utf-8" } });
}
