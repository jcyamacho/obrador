import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { defineMiddleware } from "hono/handler";
import { z } from "zod";
import { isImageType } from "@/images/format.ts";
import { decodeImage } from "@/images/process.ts";
import { createWorkQueue, type Place } from "@/images/queue.ts";
import { type Limits, uploadBodyCap } from "@/limits.ts";
import { moduleLogger } from "@/logging.ts";
import type { ImageRow } from "@/storage/db/schema.ts";
import { removeImageFiles, storedBytes, storedFiles, writeImageFiles } from "@/storage/files.ts";
import { imageIdSchema } from "@/storage/ids.ts";
import { trimDeleted } from "@/storage/purge.ts";
import { quotaFor } from "@/storage/quota.ts";
import {
  requireSameOrigin,
  type requireSession,
  type requireSite,
  type SessionEnv,
  type SiteEnv,
} from "./access.ts";
import { errorResponse, tooLargeResponse } from "./errors.ts";
import { imageJson } from "./image-json.ts";
import { encodeCursor, pageQuerySchema } from "./paging.ts";
import type { SessionUser } from "./session.ts";
import { valid } from "./validation.ts";

const log = moduleLogger("images");

export type ImageRoutesDeps = {
  site: ReturnType<typeof requireSite>;
  session: ReturnType<typeof requireSession>;
  limits: Limits;
  now: () => Date;
  newId: () => string;
  hasRoom: () => Promise<boolean>;
};

/**
 * Decoding can take close to 1 GB of the memory that every part of the installation shares, so it
 * runs one image at a time. An upload takes its place before its body is read, because the bodies
 * that wait are in memory too. One user can take half of the places, so others can still upload.
 */
const UPLOAD_LIMITS = { maxPlaces: 16, maxPlacesPerOwner: 8 };

type UploadEnv = { Variables: { place: Place } };

/** The owner and every admin may read an image's record, use it and delete it. */
function canManage(user: SessionUser, row: ImageRow): boolean {
  return user.isAdmin || row.ownerId === user.id;
}

/** Listing, uploading, reading and deleting the images of the request's store. */
export function imageRoutes(deps: ImageRoutesDeps) {
  const { site, session, limits } = deps;
  const images = new Hono();
  const decoding = createWorkQueue(UPLOAD_LIMITS);

  const pageQuery = valid("query", pageQuerySchema, (c) =>
    c.json({ error: "bad_request", message: "Invalid limit or cursor." }, 400),
  );

  images.get("/", site, session, pageQuery, (c) => {
    const { store, user } = c.var;
    const page = c.req.valid("query");
    if (page.all && !user.isAdmin) {
      return errorResponse(c, "forbidden");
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
    const list = rows.flatMap((row) => {
      const type = row.type;
      return isImageType(type) ? [imageJson({ ...row, type })] : [];
    });
    return c.json({ images: list, nextCursor });
  });

  // Refused before the body is read when the user may not upload, has no space left at all, or
  // the service cannot take the image now.
  const mayUpload = defineMiddleware<SiteEnv & SessionEnv & UploadEnv>(async (c, next) => {
    const { store, user } = c.var;
    if (user.mustChangePassword) {
      return errorResponse(c, "password_change_required");
    }
    if (store.index.usedBytes(user.id) >= quotaFor(limits, user.isAdmin)) {
      return errorResponse(c, "quota_exceeded");
    }
    const hasRoom = await deps.hasRoom();
    if (!hasRoom) {
      log.error("Refused an upload: the volume is almost full");
      return errorResponse(c, "disk_full");
    }

    const place = decoding.reserve(user.id);
    if (place === null) {
      return errorResponse(c, "busy");
    }
    c.set("place", place);
    try {
      await next();
    } finally {
      place.leave();
    }
  });

  // `Bun.serve` bounds every body. This bounds an upload's to one file and its form, and
  // reads none of it when its declared length is already over.
  const uploadBody = bodyLimit({
    maxSize: uploadBodyCap(limits.maxFileBytes),
    onError: (c) => tooLargeResponse(c, limits.maxFileBytes),
  });

  const uploadFormSchema = z.object({ file: z.file().max(limits.maxFileBytes) });
  const uploadForm = valid("form", uploadFormSchema, (c, error) =>
    error.issues.some((issue) => issue.code === "too_big")
      ? tooLargeResponse(c, limits.maxFileBytes)
      : errorResponse(c, "bad_request"),
  );

  images.post(
    "/",
    site,
    requireSameOrigin,
    session,
    mayUpload,
    uploadBody,
    uploadForm,
    async (c) => {
      const { store, user, site, place } = c.var;
      const bytes = await c.req.valid("form").file.bytes();
      const image = await place.run(() => decodeImage(bytes));

      const id = deps.newId();
      const files = storedFiles(image);
      const size = storedBytes(files);
      await writeImageFiles(store.root, id, files);

      const row = {
        id,
        ownerId: user.id,
        type: image.type,
        width: image.width,
        height: image.height,
        bytes: size,
        created: deps.now(),
      };
      // Files without a row are never served; they go again unless the row is written.
      let recorded = false;
      try {
        recorded = store.index.insertWithinQuota(row, quotaFor(limits, user.isAdmin));
      } finally {
        if (!recorded) {
          await removeImageFiles(store.root, id);
        }
      }
      if (!recorded) {
        return errorResponse(c, "quota_exceeded");
      }

      log.info("User {userId} uploaded image {id} ({type}, {bytes} bytes) to {store}", {
        userId: user.id,
        id,
        type: image.type,
        bytes: size,
        store: site.store,
      });
      return c.json(imageJson({ ...row, deleted: null }), 201);
    },
  );

  const imageParam = valid("param", z.object({ id: imageIdSchema }), (c) =>
    errorResponse(c, "not_found"),
  );

  images.get("/:id", site, session, imageParam, (c) => {
    const { store, user } = c.var;
    const { id } = c.req.valid("param");

    const row = store.index.findLive(id);
    const type = row?.type;
    if (row === undefined || type === undefined || !isImageType(type)) {
      return errorResponse(c, "not_found");
    }
    if (!canManage(user, row)) {
      return errorResponse(c, "forbidden");
    }
    return c.json(imageJson({ ...row, type }));
  });

  images.delete("/:id", site, requireSameOrigin, session, imageParam, async (c) => {
    const { store, user, site } = c.var;
    const { id } = c.req.valid("param");

    const row = store.index.findLive(id);
    if (row === undefined) {
      return errorResponse(c, "not_found");
    }
    if (!canManage(user, row)) {
      return errorResponse(c, "forbidden");
    }

    store.index.markDeleted(id, deps.now());
    log.info("User {userId} deleted image {id} of {ownerId} in {store}", {
      userId: user.id,
      id,
      ownerId: row.ownerId,
      store: site.store,
    });

    // The image is deleted already, so a failure here must not fail the request.
    await trimDeleted(store.root, store.index, row.ownerId, limits.userQuotaBytes).catch(
      (error: unknown) => {
        log.error("Removing the oldest deleted images of {ownerId} failed: {error}", {
          ownerId: row.ownerId,
          error,
        });
      },
    );
    return c.body(null, 204);
  });

  return images;
}
