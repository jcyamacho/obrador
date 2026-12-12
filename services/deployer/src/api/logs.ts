import type { LogKind, SocketOperations } from "../deployer.ts";
import { json } from "../http.ts";
import { isReleaseId } from "../release-id.ts";

const KINDS: readonly string[] = ["deploy", "release", "preview"];
const DEFAULT_TAIL = 200;
const MAX_TAIL = 5000;

export async function logsRoute(operations: SocketOperations, url: URL): Promise<Response> {
  const kind = url.searchParams.get("kind") ?? "deploy";
  const release = url.searchParams.get("release") ?? undefined;
  const tail = Number(url.searchParams.get("tail") ?? DEFAULT_TAIL);

  if (!KINDS.includes(kind)) {
    return json({ ok: false, message: "kind must be deploy, release or preview." }, 400);
  }
  if (release !== undefined && !isReleaseId(release)) {
    return json(
      { ok: false, message: "A release id is 'seed' or a full 40-character commit SHA." },
      400,
    );
  }
  if (!Number.isInteger(tail) || tail < 1 || tail > MAX_TAIL) {
    return json({ ok: false, message: `tail must be a whole number from 1 to ${MAX_TAIL}.` }, 400);
  }

  const result = await operations.logs({ kind: kind as LogKind, release, tail });
  return json(result, result.ok ? 200 : 404);
}
