import { Hono } from "hono";
import { defineMiddleware } from "hono/handler";
import { HTTPException } from "hono/http-exception";
import { validator } from "hono/validator";
import { z } from "zod";
import type { SocketOperations } from "@/deployer.ts";
import { errorMessage, moduleLogger } from "@/logging.ts";
import { releaseIdSchema } from "@/release-id.ts";
import { firstProblem } from "@/validation.ts";
import { deployEvents } from "./deploy.ts";

const log = moduleLogger("api");
const UNIX_USER = /^[a-z_][a-z0-9_-]{0,31}$/i;
const MAX_TAIL = 5000;
const TAIL_RULE = `tail must be a whole number from 1 to ${MAX_TAIL}.`;

const logsQuery = z.object({
  kind: z
    .enum(["deploy", "release", "preview"], { error: "kind must be deploy, release or preview." })
    .default("deploy"),
  release: releaseIdSchema.optional(),
  tail: z.coerce
    .number({ error: TAIL_RULE })
    .int({ error: TAIL_RULE })
    .min(1, { error: TAIL_RULE })
    .max(MAX_TAIL, { error: TAIL_RULE })
    .default(200),
});

// Without a release, the rollback goes to the previous one.
const rollbackBody = z.object(
  { release: releaseIdSchema.optional() },
  { error: "The request body must be a JSON object." },
);

export function callerOf(request: Request): string {
  const header = request.headers.get("x-obrador-caller") ?? "";
  return UNIX_USER.test(header) ? header : "unknown";
}

// Every failure on the socket has this shape. The CLI prints the message.
function failure(message: string): { ok: false; message: string } {
  return { ok: false, message };
}

// Checks one part of a request against a schema. A request that fails gets 400 with the first
// problem.
function valid<Target extends "query" | "json", Schema extends z.ZodType>(
  target: Target,
  schema: Schema,
) {
  return validator(target, (value, c) => {
    const parsed = schema.safeParse(value);
    if (parsed.success) return parsed.data;
    return c.json(failure(firstProblem(parsed.error)), 400);
  });
}

// Hono reads a body as JSON only when the request declares it as JSON. A body of another type
// would count as an empty object, so it is refused.
const jsonBodyOnly = defineMiddleware(async (c, next) => {
  const type = c.req.header("content-type");
  if (type !== undefined && !/^application\/json\b/i.test(type)) {
    return c.json(failure("The request body must be JSON."), 400);
  }
  await next();
});

// The whole surface of the socket. Any other method or path is 404.
export function createSocketHandler(
  operations: SocketOperations,
): (request: Request) => Promise<Response> {
  const app = new Hono<{ Variables: { caller: string } }>();

  app.notFound((c) => c.json(failure("Not found."), 404));

  app.onError((error, c) => {
    // Hono raises this for a JSON body that cannot be parsed.
    if (error instanceof HTTPException) return c.json(failure(error.message), error.status);

    log.error("{route} failed: {message}", {
      route: `${c.req.method} ${c.req.path}`,
      message: errorMessage(error),
    });
    return c.json(failure("Internal error."), 500);
  });

  app.use(async (c, next) => {
    const caller = callerOf(c.req.raw);
    log.info("{caller} called {route}", { caller, route: `${c.req.method} ${c.req.path}` });
    c.set("caller", caller);
    await next();
  });

  app.post("/v1/deploy", (c) => {
    const events = deployEvents(operations, c.var.caller);
    return c.body(events, 200, { "content-type": "application/x-ndjson; charset=utf-8" });
  });

  app.get("/v1/status", async (c) => {
    const status = await operations.status();
    return c.json(status);
  });

  app.get("/v1/logs", valid("query", logsQuery), async (c) => {
    const { kind, release, tail } = c.req.valid("query");
    const result = await operations.logs({ kind, release, tail });
    return c.json(result, result.ok ? 200 : 404);
  });

  app.post("/v1/rollback", jsonBodyOnly, valid("json", rollbackBody), async (c) => {
    const { release } = c.req.valid("json");
    const result = await operations.rollback(release, c.var.caller);
    return c.json(result, result.ok ? 200 : 409);
  });

  app.post("/v1/preview/restart", async (c) => {
    const result = await operations.restartPreview(c.var.caller);
    return c.json(result, result.ok ? 200 : 409);
  });

  app.get("/v1/preview/accounts", async (c) => {
    const result = await operations.testAccounts();
    return c.json(result, result.ok ? 200 : 409);
  });

  app.post("/v1/preview/accounts/reset", async (c) => {
    const result = await operations.resetTestAccounts(c.var.caller);
    return c.json(result, result.ok ? 200 : 409);
  });

  app.post("/v1/db/reset-dev", async (c) => {
    const result = await operations.resetDevDatabase(c.var.caller);
    return c.json(result, result.ok ? 200 : 409);
  });

  // Names for both environments, values only for dev. Production values never leave on the
  // socket.
  app.get("/v1/env", async (c) => {
    const listing = await operations.env();
    return c.json({
      prod: { names: listing.prod.names },
      dev: { variables: listing.dev.variables },
    });
  });

  return async (request) => app.fetch(request);
}
