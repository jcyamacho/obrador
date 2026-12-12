import type { SocketOperations } from "../deployer.ts";
import { json } from "../http.ts";

export async function previewRestartRoute(
  operations: SocketOperations,
  caller: string,
): Promise<Response> {
  const result = await operations.restartPreview(caller);
  return json(result, result.ok ? 200 : 409);
}
