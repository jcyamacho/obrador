import { imageJson, json, MEDIA_PREFIX } from "./api.ts";
import type { ImageRow } from "./db/schema.ts";
import { type ErrorKind, errorResponse, tooLargeResponse } from "./errors.ts";
import { removeImageFiles, variantPath, writeImageFiles } from "./files.ts";
import {
  type Hosts,
  isSameOrigin,
  type RequestSite,
  resolveSite,
  type StoreName,
} from "./hosts.ts";
import { isImageId, parseVariant } from "./ids.ts";
import { isImageType } from "./image-type.ts";
import { type Limits, MAX_PIXELS } from "./limits.ts";
import { moduleLogger } from "./logging.ts";
import { encodeCursor, parsePageRequest } from "./paging.ts";
import { quotaFor } from "./quota.ts";
import { fileEtag, fileHeaders, matchesEtag } from "./serve-file.ts";
import type { SessionLookup, SessionUser } from "./session.ts";
import type { ImageIndex } from "./store.ts";
import { readUpload, storedBytes, storedFiles } from "./upload.ts";

const log = moduleLogger("router");

export type Store = { root: string; index: ImageIndex };

export type RouterDeps = {
  hosts: Hosts;
  stores: Record<StoreName, Store>;
  lookUpSession: SessionLookup;
  limits: Limits;
  now: () => Date;
  newId: () => string;
};

type Route =
  | { name: "healthz" }
  | { name: "limits" }
  | { name: "images" }
  | { name: "image"; id: string }
  | { name: "file"; id: string; variant: string };

/** The route of a path under `/_media`, or null. Ids and variants are checked by the handlers. */
export function matchRoute(pathname: string): Route | null {
  const parts = pathname.split("/").slice(1);
  if (parts[0] !== MEDIA_PREFIX.slice(1)) {
    return null;
  }
  const rest = parts.slice(1);
  if (rest.length === 1 && rest[0] === "healthz") {
    return { name: "healthz" };
  }
  if (rest.length === 2 && rest[0] === "api" && rest[1] === "limits") {
    return { name: "limits" };
  }
  if (rest[0] === "api" && rest[1] === "images") {
    if (rest.length === 2) {
      return { name: "images" };
    }
    if (rest.length === 3 && rest[2] !== undefined) {
      return { name: "image", id: rest[2] };
    }
    return null;
  }
  if (rest.length === 2 && rest[0] !== undefined && rest[1] !== undefined) {
    return { name: "file", id: rest[0], variant: rest[1] };
  }
  return null;
}

/** The owner and every admin may read an image's record, use it and delete it. */
function canManage(user: SessionUser, row: ImageRow): boolean {
  return user.isAdmin || row.ownerId === user.id;
}

function text(message: string, status: number, headers: Record<string, string> = {}): Response {
  return new Response(`${message}\n`, {
    status,
    headers: {
      "content-type": "text/plain; charset=utf-8",
      "cache-control": "no-store",
      ...headers,
    },
  });
}

export function createRouter(deps: RouterDeps): (request: Request) => Promise<Response> {
  type Authorized = { site: RequestSite; store: Store; user: SessionUser };

  /** Host, then same-origin for state changes, then the session: the order every API route uses. */
  const authorize = async (
    request: Request,
    stateChanging: boolean,
  ): Promise<Authorized | ErrorKind> => {
    const site = resolveSite(request.headers, deps.hosts);
    if (site === null) {
      return "unknown_host";
    }
    if (stateChanging && !isSameOrigin(request.headers, site)) {
      return "cross_origin";
    }
    const user = await deps.lookUpSession(request.headers);
    if (user === null) {
      return "unauthenticated";
    }
    return { site, store: deps.stores[site.store], user };
  };

  const upload = async (request: Request): Promise<Response> => {
    const auth = await authorize(request, true);
    if (typeof auth === "string") {
      return errorResponse(auth);
    }
    const { store, user, site } = auth;
    if (user.mustChangePassword) {
      return errorResponse("password_change_required");
    }

    // Refused before the body is read when the user has no space left at all.
    const quota = quotaFor(deps.limits, user.isAdmin);
    if (store.index.usedBytes(user.id) >= quota) {
      return errorResponse("quota_exceeded");
    }

    const outcome = await readUpload(request, deps.limits.maxFileBytes);
    if (outcome.kind === "too_large") {
      return tooLargeResponse(deps.limits.maxFileBytes);
    }
    if (outcome.kind !== "ok") {
      return errorResponse(outcome.kind);
    }

    const { image } = outcome;
    const id = deps.newId();
    const files = storedFiles(image);
    const bytes = storedBytes(files);
    await writeImageFiles(store.root, id, files);

    const row = {
      id,
      ownerId: user.id,
      type: image.type,
      width: image.width,
      height: image.height,
      bytes,
      created: deps.now(),
    };
    // Files without a row are never served; they go again unless the row is written.
    let recorded = false;
    try {
      recorded = store.index.insertWithinQuota(row, quota);
    } finally {
      if (!recorded) {
        await removeImageFiles(store.root, id);
      }
    }
    if (!recorded) {
      return errorResponse("quota_exceeded");
    }

    log.info("User {userId} uploaded image {id} ({type}, {bytes} bytes) to {store}", {
      userId: user.id,
      id,
      type: image.type,
      bytes,
      store: site.store,
    });
    return json(imageJson({ ...row, deleted: null }), 201);
  };

  const list = async (request: Request, url: URL): Promise<Response> => {
    const auth = await authorize(request, false);
    if (typeof auth === "string") {
      return errorResponse(auth);
    }
    const { store, user } = auth;

    const page = parsePageRequest(url.searchParams);
    if (page === null) {
      return json({ error: "bad_request", message: "Invalid limit or cursor." }, 400);
    }
    if (page.all && !user.isAdmin) {
      return errorResponse("forbidden");
    }

    const rows = store.index.list({
      ownerId: page.all ? null : user.id,
      cursor: page.cursor,
      limit: page.limit,
    });
    const last = rows.at(-1);
    const nextCursor =
      rows.length === page.limit && last !== undefined
        ? encodeCursor({ created: last.created.getTime(), id: last.id })
        : null;
    const images = rows.flatMap((row) => {
      const type = row.type;
      return isImageType(type) ? [imageJson({ ...row, type })] : [];
    });
    return json({ images, nextCursor });
  };

  const show = async (request: Request, id: string): Promise<Response> => {
    const auth = await authorize(request, false);
    if (typeof auth === "string") {
      return errorResponse(auth);
    }
    const { store, user } = auth;

    const row = isImageId(id) ? store.index.findLive(id) : undefined;
    const type = row?.type;
    if (row === undefined || type === undefined || !isImageType(type)) {
      return errorResponse("not_found");
    }
    if (!canManage(user, row)) {
      return errorResponse("forbidden");
    }
    return json(imageJson({ ...row, type }));
  };

  const remove = async (request: Request, id: string): Promise<Response> => {
    const auth = await authorize(request, true);
    if (typeof auth === "string") {
      return errorResponse(auth);
    }
    const { store, user, site } = auth;

    const row = isImageId(id) ? store.index.findLive(id) : undefined;
    if (row === undefined) {
      return errorResponse("not_found");
    }
    if (!canManage(user, row)) {
      return errorResponse("forbidden");
    }

    store.index.markDeleted(id, deps.now());
    log.info("User {userId} deleted image {id} of {ownerId} in {store}", {
      userId: user.id,
      id,
      ownerId: row.ownerId,
      store: site.store,
    });
    return new Response(null, { status: 204, headers: { "cache-control": "no-store" } });
  };

  const serveFile = async (request: Request, id: string, rawVariant: string) => {
    const site = resolveSite(request.headers, deps.hosts);
    if (site === null) {
      return errorResponse("unknown_host");
    }
    const variant = parseVariant(rawVariant);
    if (variant === null || !isImageId(id)) {
      return errorResponse("not_found");
    }
    const store = deps.stores[site.store];
    const row = store.index.findLive(id);
    const type = row?.type;
    if (type === undefined || !isImageType(type)) {
      return errorResponse("not_found");
    }

    const etag = fileEtag(id, variant);
    const headers = fileHeaders(type, variant, etag);
    if (matchesEtag(request.headers.get("if-none-match"), etag)) {
      return new Response(null, { status: 304, headers });
    }

    const file = Bun.file(variantPath(store.root, id, variant, type));
    if (!(await file.exists())) {
      log.error("Image {id} is recorded in {store} but its {variant} file is missing", {
        id,
        store: site.store,
        variant,
      });
      return errorResponse("not_found");
    }
    if (request.method === "HEAD") {
      headers.set("content-length", String(file.size));
      return new Response(null, { status: 200, headers });
    }
    return new Response(file, { status: 200, headers });
  };

  /** Public: what a page needs to check a file before sending it. */
  const limits = (): Response =>
    json({ maxFileBytes: deps.limits.maxFileBytes, maxPixels: MAX_PIXELS });

  const healthz = async (): Promise<Response> => {
    try {
      deps.stores.prod.index.ping();
      deps.stores.dev.index.ping();
    } catch (error) {
      log.error("Health check failed: {error}", { error });
      return json({ status: "unavailable" }, 503);
    }
    return json({ status: "ok" });
  };

  const dispatch = async (request: Request, url: URL): Promise<Response> => {
    const route = matchRoute(url.pathname);
    const method = request.method;
    const allow = (methods: string) => text("Method not allowed", 405, { allow: methods });

    switch (route?.name) {
      case "healthz":
        return method === "GET" || method === "HEAD" ? healthz() : allow("GET, HEAD");
      case "limits":
        return method === "GET" ? limits() : allow("GET");
      case "images":
        if (method === "POST") {
          return upload(request);
        }
        return method === "GET" ? list(request, url) : allow("GET, POST");
      case "image":
        if (method === "GET") {
          return show(request, route.id);
        }
        return method === "DELETE" ? remove(request, route.id) : allow("GET, DELETE");
      case "file":
        return method === "GET" || method === "HEAD"
          ? serveFile(request, route.id, route.variant)
          : allow("GET, HEAD");
      default:
        return errorResponse("not_found");
    }
  };

  return async (request) => {
    // Bun builds the URL from the Host header, which a client can make unparseable.
    if (!URL.canParse(request.url)) {
      return text("Bad request", 400);
    }
    const url = new URL(request.url);

    try {
      return await dispatch(request, url);
    } catch (error) {
      const { pathname } = url;
      log.error("{method} {pathname} failed: {error}", { method: request.method, pathname, error });
      return text("Internal server error", 500);
    }
  };
}
