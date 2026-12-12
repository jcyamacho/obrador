import type { SocketOperations } from "../deployer.ts";
import { json } from "../http.ts";
import { isReleaseId } from "../release-id.ts";

async function requestedRelease(request: Request): Promise<unknown> {
  const text = await request.text();
  if (text.trim() === "") return undefined;
  const body: unknown = JSON.parse(text);
  return typeof body === "object" && body !== null ? (body as { release?: unknown }).release : body;
}

export async function rollbackRoute(
  operations: SocketOperations,
  request: Request,
  caller: string,
): Promise<Response> {
  let release: unknown;
  try {
    release = await requestedRelease(request);
  } catch {
    return json({ ok: false, message: "The request body must be JSON." }, 400);
  }

  if (release !== undefined && !isReleaseId(release)) {
    return json(
      { ok: false, message: "A release id is 'seed' or a full 40-character commit SHA." },
      400,
    );
  }

  const result = await operations.rollback(release, caller);
  return json(result, result.ok ? 200 : 409);
}
