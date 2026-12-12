import type { SocketOperations } from "../deployer.ts";
import { type Handler, json } from "../http.ts";
import { moduleLogger } from "../logging.ts";
import { resetDevRoute } from "./db.ts";
import { deployRoute } from "./deploy.ts";
import { envRoute } from "./env.ts";
import { logsRoute } from "./logs.ts";
import { previewRestartRoute } from "./preview.ts";
import { rollbackRoute } from "./rollback.ts";
import { statusRoute } from "./status.ts";

const log = moduleLogger("api");
const UNIX_USER = /^[a-z_][a-z0-9_-]{0,31}$/i;

export function callerOf(request: Request): string {
  const header = request.headers.get("x-obrador-caller") ?? "";
  return UNIX_USER.test(header) ? header : "unknown";
}

// The whole surface of the socket. Any other method or path is 404.
export function createSocketHandler(operations: SocketOperations): Handler {
  return async (request) => {
    const url = new URL(request.url);
    const caller = callerOf(request);
    const route = `${request.method} ${url.pathname}`;
    log.info("{caller} called {route}", { caller, route });

    switch (route) {
      case "POST /v1/deploy":
        return deployRoute(operations, caller);
      case "GET /v1/status":
        return statusRoute(operations);
      case "GET /v1/logs":
        return logsRoute(operations, url);
      case "POST /v1/rollback":
        return rollbackRoute(operations, request, caller);
      case "POST /v1/preview/restart":
        return previewRestartRoute(operations, caller);
      case "POST /v1/db/reset-dev":
        return resetDevRoute(operations, caller);
      case "GET /v1/env":
        return envRoute(operations);
      default:
        return json({ ok: false, message: "Not found." }, 404);
    }
  };
}
