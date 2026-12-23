import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import sharp from "sharp";
import type { ImageType } from "@/images/format.ts";
import type { SessionUser } from "@/http/session.ts";
import { openStore } from "@/storage/stores.ts";
import { createRouter } from "@/http/router.ts";
import { newImageId } from "@/storage/ids.ts";
import { DEFAULT_LIMITS, type Limits } from "@/limits.ts";

export const APP_HOST = "app.example.com";
export const PREVIEW_HOST = "preview.example.com";

/**
 * For tests: an image whose EXIF says "rotate 90°" (except GIF, which has no
 * EXIF) and carries a copyright and a GPS field that must not survive.
 */
export async function makeImage(type: ImageType, width = 1000, height = 500): Promise<Uint8Array> {
  const pipeline = sharp({ create: { width, height, channels: 3, background: "#c33" } });
  const tagged =
    type === "gif"
      ? pipeline
      : pipeline
          .withMetadata({ orientation: 6 })
          .withExifMerge({ IFD0: { Copyright: "secret-owner" }, IFD3: { GPSLatitudeRef: "N" } });
  return tagged.toFormat(type).toBuffer();
}

export type TestUser = SessionUser & { cookie: string };

export const ALICE: TestUser = {
  id: "alice",
  isAdmin: false,
  mustChangePassword: false,
  cookie: "s=alice",
};
export const BOB: TestUser = {
  id: "bob",
  isAdmin: false,
  mustChangePassword: false,
  cookie: "s=bob",
};
export const ADMIN: TestUser = {
  id: "root",
  isAdmin: true,
  mustChangePassword: false,
  cookie: "s=root",
};
export const NEWBIE: TestUser = {
  id: "newbie",
  isAdmin: false,
  mustChangePassword: true,
  cookie: "s=newbie",
};

/** An admin whose account exists only in the preview, as the auth server answers for that host. */
export const PREVIEW_ADMIN: TestUser = {
  id: "test-admin",
  isAdmin: true,
  mustChangePassword: false,
  cookie: "s=test-admin",
};

const USERS = [ALICE, BOB, ADMIN, NEWBIE];

/** For tests: both stores in a temporary media directory and a router over them. */
export async function openTestMedia(
  now: () => Date = () => new Date(),
  limits: Limits = DEFAULT_LIMITS,
  hasRoom: () => Promise<boolean> = async () => true,
) {
  const mediaDir = await mkdtemp(join(tmpdir(), "obrador-media-"));
  const prod = await openStore(mediaDir, "prod");
  const dev = await openStore(mediaDir, "dev");
  const sessionLookups: Headers[] = [];

  const handle = createRouter({
    hosts: { app: APP_HOST, preview: PREVIEW_HOST },
    stores: { prod, dev },
    lookUpSession: async (headers) => {
      sessionLookups.push(headers);
      const cookie = headers.get("cookie");
      const known =
        headers.get("x-forwarded-host") === PREVIEW_HOST ? [...USERS, PREVIEW_ADMIN] : USERS;
      const user = known.find((candidate) => candidate.cookie === cookie);
      return user === undefined
        ? null
        : { id: user.id, isAdmin: user.isAdmin, mustChangePassword: user.mustChangePassword };
    },
    limits,
    now,
    newId: newImageId,
    hasRoom,
  });

  const close = async () => {
    prod.close();
    dev.close();
    await rm(mediaDir, { recursive: true, force: true });
  };
  return { mediaDir, prod, dev, handle, sessionLookups, close };
}

type RequestOptions = {
  method?: string;
  host?: string;
  user?: TestUser;
  origin?: string | null;
  headers?: Record<string, string>;
  body?: BodyInit | ReadableStream<Uint8Array>;
};

/** A request as Traefik forwards it from a browser page of `host`. */
export function mediaRequest(path: string, options: RequestOptions = {}): Request {
  const host = options.host ?? APP_HOST;
  const headers = new Headers({
    "x-forwarded-host": host,
    "x-forwarded-proto": "https",
    ...options.headers,
  });
  const origin = options.origin === undefined ? `https://${host}` : options.origin;
  if (origin !== null) {
    headers.set("origin", origin);
  }
  if (options.user !== undefined) {
    headers.set("cookie", options.user.cookie);
  }
  return new Request(`http://127.0.0.1:4400${path}`, {
    method: options.method ?? "GET",
    headers,
    body: options.body,
    duplex: "half",
  } as RequestInit);
}

export function uploadRequest(
  bytes: Uint8Array,
  options: RequestOptions & { fileName?: string; fileType?: string } = {},
): Request {
  const form = new FormData();
  const blob = new Blob([new Uint8Array(bytes)], { type: options.fileType ?? "image/jpeg" });
  form.set("file", blob, options.fileName ?? "photo.jpg");
  return mediaRequest("/_media/api/images", {
    user: ALICE,
    ...options,
    method: "POST",
    body: form,
  });
}
