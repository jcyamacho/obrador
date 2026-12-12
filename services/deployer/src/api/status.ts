import type { SocketOperations } from "../deployer.ts";
import { json } from "../http.ts";

export async function statusRoute(operations: SocketOperations): Promise<Response> {
  const status = await operations.status();
  return json(status);
}
