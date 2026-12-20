import { Hono } from "hono";
import { etag } from "hono/etag";
import { z } from "zod";
import { CONTENT_TYPES, type ImageType, isImageType } from "@/images/format.ts";
import { type Variant, variantSchema } from "@/images/variants.ts";
import { moduleLogger } from "@/logging.ts";
import { variantPath } from "@/storage/files.ts";
import { imageIdSchema } from "@/storage/ids.ts";
import type { requireSite } from "./access.ts";
import { errorResponse } from "./errors.ts";
import { valid } from "./validation.ts";

const log = moduleLogger("files");

/**
 * Headers of a stored file. The type comes from the stored record, never from
 * the request. The CSP sandbox and `nosniff` keep a file that a browser would
 * read as a document from running anything on the site's origin.
 */
function fileHeaders(type: ImageType, variant: Variant, etag: string): Headers {
  return new Headers({
    "content-type": variant === "original" ? CONTENT_TYPES[type] : "image/webp",
    "cache-control": "public, max-age=31536000, immutable",
    "x-content-type-options": "nosniff",
    "content-security-policy": "default-src 'none'; sandbox",
    "cross-origin-resource-policy": "same-site",
    etag,
  });
}

/** Files never change once written, so the id and variant identify the bytes. */
function fileEtag(id: string, variant: Variant): string {
  return `"${id}.${variant}"`;
}

/** The public files of the request's store: `<id>/<variant>`. */
export function fileRoutes(site: ReturnType<typeof requireSite>) {
  const files = new Hono();

  const fileParam = valid("param", z.object({ id: imageIdSchema, variant: variantSchema }), (c) =>
    errorResponse(c, "not_found"),
  );

  files.get("/:id/:variant", site, fileParam, etag(), async (c) => {
    const { store, site } = c.var;
    const { id, variant } = c.req.valid("param");

    const type = store.index.findLive(id)?.type;
    if (type === undefined || !isImageType(type)) {
      return errorResponse(c, "not_found");
    }
    const file = Bun.file(variantPath(store.root, id, variant, type));
    if (!(await file.exists())) {
      log.error("Image {id} is recorded in {store} but its {variant} file is missing", {
        id,
        store: site.store,
        variant,
      });
      return errorResponse(c, "not_found");
    }

    const headers = fileHeaders(type, variant, fileEtag(id, variant));
    // Hono answers HEAD with the headers of this answer, so the length must be among them.
    headers.set("content-length", String(file.size));
    return c.body(file, { headers });
  });

  return files;
}
