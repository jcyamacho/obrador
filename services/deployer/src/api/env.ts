import type { SocketOperations } from "../deployer.ts";
import { json } from "../http.ts";

// Names for both environments, values only for dev. Production values never leave on the socket.
export async function envRoute(operations: SocketOperations): Promise<Response> {
  const listing = await operations.env();
  return json({ prod: { names: listing.prod.names }, dev: { variables: listing.dev.variables } });
}
