import type { SocketOperations } from "@/deployer.ts";
import type { DeployEvent } from "@/pipeline/context.ts";

// One JSON event per line while the deploy runs. The deploy continues if the client goes away.
export function deployEvents(
  operations: SocketOperations,
  caller: string,
): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder();
  let open = true;

  return new ReadableStream<Uint8Array>({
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
}
