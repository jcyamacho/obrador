import type { SocketOperations } from "../deployer.ts";
import { json } from "../http.ts";

export async function resetDevRoute(
  operations: SocketOperations,
  caller: string,
): Promise<Response> {
  const result = await operations.resetDevDatabase(caller);
  return json(result, result.ok ? 200 : 409);
}
