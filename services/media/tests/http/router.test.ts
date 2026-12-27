import assert from "node:assert/strict";
import { afterAll, beforeAll, describe, test } from "bun:test";
import { readdir, stat } from "node:fs/promises";
import { join } from "node:path";
import sharp from "sharp";
import type { ImageJson } from "@/http/image-json.ts";
import { imageDir } from "@/storage/files.ts";
import { newImageId } from "@/storage/ids.ts";
import type { ImageType } from "@/images/format.ts";
import { DEFAULT_LIMITS, MB } from "@/limits.ts";
import { createRouter } from "@/http/router.ts";

const MAX_FILE_BYTES = DEFAULT_LIMITS.maxFileBytes;
const USER_QUOTA_BYTES = DEFAULT_LIMITS.userQuotaBytes;
import {
  ADMIN,
  ALICE,
  APP_HOST,
  BOB,
  makeImage,
  mediaRequest,
  NEWBIE,
  openTestMedia,
  PREVIEW_ADMIN,
  PREVIEW_HOST,
  type TestUser,
  uploadRequest,
} from "../test-support.ts";

const media = await openTestMedia();
afterAll(() => media.close());

async function upload(request: Request): Promise<{ status: number; body: unknown }> {
  const response = await media.handle(request);
  return { status: response.status, body: await response.json() };
}

async function uploaded(bytes: Uint8Array, options: Parameters<typeof uploadRequest>[1] = {}) {
  const { status, body } = await upload(uploadRequest(bytes, options));
  assert.equal(status, 201, JSON.stringify(body));
  return body as ImageJson;
}

async function errorOf(request: Request): Promise<{ status: number; error: unknown }> {
  const response = await media.handle(request);
  const body = (await response.json()) as { error?: unknown; message?: unknown };
  assert.equal(typeof body.message, "string");
  return { status: response.status, error: body.error };
}

async function fetchImage(url: string, options: Parameters<typeof mediaRequest>[1] = {}) {
  return media.handle(mediaRequest(url, { origin: null, ...options }));
}

describe("upload of each supported type", () => {
  // Source 1000x500 with EXIF orientation 6 (rotate 90°), so 500x1000 once oriented.
  // GIF has no EXIF and stays 1000x500.
  const cases: {
    type: ImageType;
    mime: string;
    size: [number, number];
    variants: Record<string, [number, number]>;
  }[] = [
    ...(["jpeg", "png", "webp", "avif"] as const).map((type) => ({
      type,
      mime: `image/${type}`,
      size: [500, 1000] as [number, number],
      variants: { sm: [320, 640], md: [500, 1000], lg: [500, 1000] } as Record<
        string,
        [number, number]
      >,
    })),
    {
      type: "gif",
      mime: "image/gif",
      size: [1000, 500],
      variants: { sm: [320, 160], md: [800, 400], lg: [1000, 500] },
    },
  ];

  for (const { type, mime, size, variants } of cases) {
    test(`${type}: four files, oriented, never upscaled, without metadata`, async () => {
      const image = await uploaded(await makeImage(type));
      assert.equal(image.type, mime);
      assert.deepEqual([image.width, image.height], size);
      assert.match(image.id, /^[A-Za-z0-9_-]{22}$/);
      assert.deepEqual(image.urls, {
        original: `/_media/${image.id}/original`,
        sm: `/_media/${image.id}/sm`,
        md: `/_media/${image.id}/md`,
        lg: `/_media/${image.id}/lg`,
      });

      const dir = imageDir(media.prod.root, image.id);
      const ext = type === "jpeg" ? "jpg" : type;
      const names = (await readdir(dir)).toSorted();
      assert.deepEqual(names, [`original.${ext}`, "lg.webp", "md.webp", "sm.webp"].toSorted());

      const sizes = await Promise.all(names.map((name) => stat(join(dir, name))));
      assert.equal(
        image.bytes,
        sizes.reduce((total, info) => total + info.size, 0),
      );

      const sharpFormat = type === "avif" ? "heif" : type;
      for (const [variant, expected] of Object.entries({ original: size, ...variants })) {
        const response = await fetchImage(image.urls[variant as keyof typeof image.urls]);
        assert.equal(response.status, 200);
        const bytes = new Uint8Array(await response.arrayBuffer());
        const metadata = await sharp(bytes).metadata();
        assert.equal(metadata.format, variant === "original" ? sharpFormat : "webp");
        assert.deepEqual([metadata.width, metadata.height], expected, variant);
        assert.equal(metadata.exif, undefined, `${variant} keeps EXIF`);
        assert.equal(metadata.xmp, undefined, `${variant} keeps XMP`);
        assert.equal(metadata.iptc, undefined, `${variant} keeps IPTC`);
        assert.equal(metadata.orientation, undefined, `${variant} keeps an orientation`);
      }
    });
  }

  test("an animated GIF stays animated; its variants use the first frame", async () => {
    const frames = await Promise.all(
      ["#f00", "#0f0", "#00f"].map((background) =>
        sharp({ create: { width: 60, height: 40, channels: 4, background } })
          .png()
          .toBuffer(),
      ),
    );
    const gif = await sharp(frames, { join: { animated: true } })
      .gif()
      .toBuffer();
    const image = await uploaded(gif);
    assert.deepEqual([image.width, image.height], [60, 40]);

    const original = await fetchImage(image.urls.original);
    const originalMeta = await sharp(await original.arrayBuffer(), { animated: true }).metadata();
    assert.equal(originalMeta.pages, 3);

    const small = await fetchImage(image.urls.sm);
    const smallMeta = await sharp(await small.arrayBuffer()).metadata();
    assert.deepEqual([smallMeta.width, smallMeta.height, smallMeta.pages ?? 1], [60, 40, 1]);
  });
});

describe("refused uploads", () => {
  const html = new TextEncoder().encode("<!doctype html><script>alert(document.cookie)</script>");
  const svg = new TextEncoder().encode(
    '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><script>alert(1)</script></svg>',
  );

  test("HTML or SVG named .jpg and declared image/jpeg is not a supported image", async () => {
    for (const bytes of [html, svg]) {
      const result = await errorOf(
        uploadRequest(bytes, { fileName: "cat.jpg", fileType: "image/jpeg" }),
      );
      assert.deepEqual(result, { status: 415, error: "unsupported_type" });
    }
  });

  test("JPEG magic bytes followed by garbage cannot be decoded", async () => {
    const fake = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, ...new TextEncoder().encode("<html>")]);
    assert.deepEqual(await errorOf(uploadRequest(fake)), { status: 422, error: "undecodable" });
  });

  test("a file over 20 MB is refused", async () => {
    const big = new Uint8Array(MAX_FILE_BYTES + 1);
    big.set(await makeImage("jpeg", 10, 10));
    assert.deepEqual(await errorOf(uploadRequest(big)), { status: 413, error: "too_large" });
  });

  test("an upload body over the cap is refused without reading the rest of it", async () => {
    const chunk = new Uint8Array(1024 * 1024);
    let pulled = 0;
    const endless = new ReadableStream<Uint8Array>({
      pull(controller) {
        pulled += chunk.byteLength;
        controller.enqueue(chunk);
      },
    });
    const request = mediaRequest("/_media/api/images", {
      method: "POST",
      user: ALICE,
      headers: { "content-type": "multipart/form-data; boundary=x" },
      body: endless,
    });
    assert.deepEqual(await errorOf(request), { status: 413, error: "too_large" });
    // At most the cap plus what the stream had queued ahead when reading stopped.
    assert.ok(pulled < MAX_FILE_BYTES + 8 * chunk.byteLength, `read ${pulled} bytes`);
  });

  test("a declared Content-Length over the cap is refused before any byte is read", async () => {
    let pulled = 0;
    const body = new ReadableStream<Uint8Array>(
      {
        pull(controller) {
          pulled += 1;
          controller.enqueue(new Uint8Array(1));
        },
      },
      { highWaterMark: 0 },
    );
    const request = mediaRequest("/_media/api/images", {
      method: "POST",
      user: ALICE,
      headers: {
        "content-type": "multipart/form-data; boundary=x",
        "content-length": String(MAX_FILE_BYTES * 2),
      },
      body,
    });
    assert.deepEqual(await errorOf(request), { status: 413, error: "too_large" });
    assert.equal(pulled, 0);
  });

  test("a decompression bomb is refused from its declared dimensions", async () => {
    // 8000x8000 = 64 megapixels of one color: a few hundred KB on disk.
    const bomb = await sharp({
      create: { width: 8000, height: 8000, channels: 3, background: "#000" },
    })
      .png({ compressionLevel: 9 })
      .toBuffer();
    assert.ok(bomb.length < 2 * 1024 * 1024);
    assert.deepEqual(await errorOf(uploadRequest(bomb)), { status: 413, error: "too_many_pixels" });
  });

  test("a form without a file field is a bad request", async () => {
    const form = new FormData();
    form.set("image", "not a file");
    const request = mediaRequest("/_media/api/images", { method: "POST", user: ALICE, body: form });
    assert.equal((await errorOf(request)).status, 400);
  });
});

describe("who may upload", () => {
  let jpeg: Uint8Array;
  beforeAll(async () => {
    jpeg = await makeImage("jpeg", 20, 20);
  });

  test("without a session: 401, and the body is not read", async () => {
    const request = uploadRequest(jpeg, { user: undefined });
    assert.deepEqual(await errorOf(request), { status: 401, error: "unauthenticated" });
    assert.equal(request.bodyUsed, false);
  });

  test("a user who must change the password: 403", async () => {
    const result = await errorOf(uploadRequest(jpeg, { user: NEWBIE }));
    assert.deepEqual(result, { status: 403, error: "password_change_required" });
  });

  test("another origin, a missing Origin or a cross-site fetch: 403 without asking for the session", async () => {
    const before = media.sessionLookups.length;
    const requests = [
      uploadRequest(jpeg, { origin: "https://evil.example" }),
      uploadRequest(jpeg, { origin: `http://${APP_HOST}` }),
      uploadRequest(jpeg, { origin: `https://${PREVIEW_HOST}` }),
      uploadRequest(jpeg, { origin: null }),
      uploadRequest(jpeg, { origin: null, headers: { "sec-fetch-site": "same-site" } }),
      uploadRequest(jpeg, {
        origin: "https://evil.example",
        headers: { "sec-fetch-site": "cross-site" },
      }),
    ];
    for (const request of requests) {
      assert.deepEqual(await errorOf(request), { status: 403, error: "cross_origin" });
    }
    assert.equal(media.sessionLookups.length, before);
  });

  test("a browser's same-origin mark is enough without an Origin", async () => {
    await uploaded(jpeg, { origin: null, headers: { "sec-fetch-site": "same-origin" } });
  });

  test("a host other than the app and preview hosts is refused", async () => {
    const result = await errorOf(uploadRequest(jpeg, { host: "agent.example.com" }));
    assert.deepEqual(result, { status: 421, error: "unknown_host" });
  });

  test("the session lookup gets the cookie and the forwarded host and proto", async () => {
    await uploaded(jpeg, { host: `${APP_HOST}:8443`, origin: `https://${APP_HOST}:8443` });
    const headers = media.sessionLookups.at(-1);
    assert.equal(headers?.get("cookie"), ALICE.cookie);
    assert.equal(headers?.get("x-forwarded-host"), `${APP_HOST}:8443`);
    assert.equal(headers?.get("x-forwarded-proto"), "https");
  });
});

describe("quota", () => {
  test("an upload that would pass the quota is refused with 507 and leaves no files", async () => {
    const quotaMedia = await openTestMedia();
    try {
      const filler = {
        id: "f".repeat(22),
        ownerId: BOB.id,
        type: "jpeg",
        width: 1,
        height: 1,
        bytes: USER_QUOTA_BYTES - 100,
        created: new Date(),
      };
      assert.equal(quotaMedia.prod.index.insertWithinQuota(filler, USER_QUOTA_BYTES), true);

      const jpeg = await makeImage("jpeg", 200, 200);
      const response = await quotaMedia.handle(uploadRequest(jpeg, { user: BOB }));
      assert.equal(response.status, 507);
      assert.equal(((await response.json()) as { error: string }).error, "quota_exceeded");
      const entries = (await readdir(quotaMedia.prod.root)).filter((name) => name !== ".incoming");
      assert.deepEqual(
        entries.filter((name) => !name.startsWith("media.db")),
        [],
      );

      // Full means no body is read at all; other users and the preview store are unaffected.
      quotaMedia.prod.index.markDeleted(filler.id, new Date());
      const exact = { ...filler, id: "g".repeat(22), bytes: USER_QUOTA_BYTES };
      assert.equal(quotaMedia.prod.index.insertWithinQuota(exact, USER_QUOTA_BYTES), true);
      const full = uploadRequest(jpeg, { user: BOB });
      assert.equal((await quotaMedia.handle(full)).status, 507);
      assert.equal(full.bodyUsed, false);
      assert.equal((await quotaMedia.handle(uploadRequest(jpeg, { user: ALICE }))).status, 201);
      const preview = uploadRequest(jpeg, { user: BOB, host: PREVIEW_HOST });
      assert.equal((await quotaMedia.handle(preview)).status, 201);

      // Deleting frees the space at once.
      quotaMedia.prod.index.markDeleted(exact.id, new Date());
      assert.equal((await quotaMedia.handle(uploadRequest(jpeg, { user: BOB }))).status, 201);
    } finally {
      await quotaMedia.close();
    }
  });
});

describe("protection of the shared container", () => {
  test("uploads without a free place are refused as busy before their body is read", async () => {
    const jpeg = await makeImage("jpeg", 20, 20);
    const send = async (user: TestUser) => {
      const request = uploadRequest(jpeg, { user });
      const { status } = await media.handle(request);
      return { user, status, bodyUsed: request.bodyUsed };
    };
    const senders = [ALICE, BOB, ADMIN].flatMap((user) => Array<TestUser>(12).fill(user));

    const results = await Promise.all(senders.map(send));

    const accepted = results.filter((result) => result.status === 201);
    const refused = results.filter((result) => result.status === 503);
    assert.equal(accepted.length, 16);
    assert.equal(accepted.filter((result) => result.user === ALICE).length, 8);
    assert.equal(refused.length, 20);
    assert.ok(refused.every((result) => !result.bodyUsed));
  });

  test("a refused upload gives its place back", async () => {
    const notAnImage = new TextEncoder().encode("not an image");
    for (let round = 0; round < 20; round += 1) {
      assert.equal((await media.handle(uploadRequest(notAnImage))).status, 415);
    }
    assert.equal((await media.handle(uploadRequest(await makeImage("jpeg", 20, 20)))).status, 201);
  });

  test("an almost full volume refuses uploads before the body is read", async () => {
    const full = await openTestMedia(undefined, undefined, async () => false);
    try {
      const request = uploadRequest(await makeImage("jpeg", 20, 20));
      const response = await full.handle(request);
      assert.equal(response.status, 503);
      assert.equal(((await response.json()) as { error: string }).error, "disk_full");
      assert.equal(request.bodyUsed, false);
    } finally {
      await full.close();
    }
  });

  test("uploading and deleting in a loop does not keep more than the quota on disk", async () => {
    const jpeg = await makeImage("jpeg", 200, 200);
    const probe = await openTestMedia();
    await probe.handle(uploadRequest(jpeg));
    const imageBytes = probe.prod.index.usedBytes(ALICE.id);
    await probe.close();

    const limits = { ...DEFAULT_LIMITS, userQuotaBytes: imageBytes * 2 };
    const small = await openTestMedia(undefined, limits);
    try {
      const ids: string[] = [];
      for (let round = 0; round < 5; round += 1) {
        const response = await small.handle(uploadRequest(jpeg));
        const { id } = (await response.json()) as ImageJson;
        ids.push(id);
        const path = `/_media/api/images/${id}`;
        await small.handle(mediaRequest(path, { method: "DELETE", user: ALICE }));
      }

      const onDisk = await Promise.all(
        ids.map((id) =>
          stat(imageDir(small.prod.root, id)).then(
            () => true,
            () => false,
          ),
        ),
      );
      assert.equal(onDisk.filter(Boolean).length, 2);
    } finally {
      await small.close();
    }
  });
});

describe("serving", () => {
  let image: ImageJson;
  beforeAll(async () => {
    image = await uploaded(await makeImage("png", 400, 300));
  });

  test("headers are exactly the contract's, with the stored type", async () => {
    const response = await fetchImage(image.urls.original, {
      headers: { accept: "text/html", "content-type": "text/html" },
    });
    assert.equal(response.status, 200);
    const body = await response.arrayBuffer();
    assert.deepEqual(Object.fromEntries(response.headers), {
      "content-type": "image/png",
      "cache-control": "public, max-age=31536000, immutable",
      "x-content-type-options": "nosniff",
      "content-security-policy": "default-src 'none'; sandbox",
      "cross-origin-resource-policy": "same-site",
      etag: `"${image.id}.original"`,
      ...(response.headers.has("content-length")
        ? { "content-length": String(body.byteLength) }
        : {}),
    });

    const variant = await fetchImage(image.urls.md);
    assert.equal(variant.headers.get("content-type"), "image/webp");
  });

  test("HEAD answers the headers without a body", async () => {
    const response = await fetchImage(image.urls.sm, { method: "HEAD" });
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("etag"), `"${image.id}.sm"`);
    assert.ok(Number(response.headers.get("content-length")) > 0);
    assert.equal((await response.arrayBuffer()).byteLength, 0);
  });

  test("If-None-Match with the ETag answers 304", async () => {
    for (const ifNoneMatch of [`"${image.id}.lg"`, `"other", W/"${image.id}.lg"`, "*"]) {
      const response = await fetchImage(image.urls.lg, {
        headers: { "if-none-match": ifNoneMatch },
      });
      assert.equal(response.status, 304, ifNoneMatch);
      assert.equal(response.headers.get("etag"), `"${image.id}.lg"`);
      assert.equal((await response.arrayBuffer()).byteLength, 0);
    }
    const stale = await fetchImage(image.urls.lg, { headers: { "if-none-match": '"other"' } });
    assert.equal(stale.status, 200);
  });

  test("unknown variants, invalid ids and paths that try to escape are 404", async () => {
    const paths = [
      `/_media/${image.id}/xl`,
      `/_media/${image.id}/original.png`,
      `/_media/${image.id}/..%2F..%2Fmedia.db`,
      `/_media/..%2F${image.id}/sm`,
      `/_media/${"A".repeat(22)}/sm`,
      `/_media/${image.id.slice(0, 21)}/sm`,
      `/_media/${image.id}/sm/extra`,
      "/_media/../prod/media.db",
    ];
    for (const path of paths) {
      assert.equal((await fetchImage(path)).status, 404, path);
    }
  });

  test("an unknown host gets nothing", async () => {
    const response = await fetchImage(image.urls.sm, { host: "evil.example" });
    assert.equal(response.status, 421);
  });
});

describe("preview and production stores", () => {
  test("an image uploaded on one host exists only on that host", async () => {
    const jpeg = await makeImage("jpeg", 30, 30);
    const onPreview = await uploaded(jpeg, { host: PREVIEW_HOST });
    const onApp = await uploaded(jpeg, { host: APP_HOST });

    assert.equal((await fetchImage(onPreview.urls.sm, { host: PREVIEW_HOST })).status, 200);
    assert.equal((await fetchImage(onPreview.urls.sm, { host: APP_HOST })).status, 404);
    assert.equal((await fetchImage(onApp.urls.sm, { host: PREVIEW_HOST })).status, 404);

    assert.ok(media.dev.index.findLive(onPreview.id));
    assert.equal(media.prod.index.findLive(onPreview.id), undefined);
    await stat(imageDir(media.dev.root, onPreview.id));
    await assert.rejects(stat(imageDir(media.prod.root, onPreview.id)));
  });
});

describe("listing", () => {
  test("a user sees their own images newest first, in pages; only admins see everyone's", async () => {
    let clock = Date.parse("2030-01-01T00:00:00Z");
    const listMedia = await openTestMedia(() => {
      clock += 1000;
      return new Date(clock);
    });
    try {
      const jpeg = await makeImage("jpeg", 20, 20);
      const ids: string[] = [];
      for (let index = 0; index < 5; index += 1) {
        const response = await listMedia.handle(uploadRequest(jpeg, { user: ALICE }));
        ids.push(((await response.json()) as ImageJson).id);
      }
      await listMedia.handle(uploadRequest(jpeg, { user: BOB }));

      const list = async (query: string, user = ALICE) => {
        const response = await listMedia.handle(
          mediaRequest(`/_media/api/images${query}`, { user }),
        );
        return {
          status: response.status,
          body: (await response.json()) as { images: ImageJson[]; nextCursor: string | null },
        };
      };

      const first = await list("?limit=2");
      assert.equal(first.status, 200);
      assert.deepEqual(
        first.body.images.map((image) => image.id),
        ids.toReversed().slice(0, 2),
      );
      assert.ok(first.body.nextCursor);

      const second = await list(`?limit=2&cursor=${first.body.nextCursor}`);
      const third = await list(`?limit=2&cursor=${second.body.nextCursor}`);
      const paged = [...first.body.images, ...second.body.images, ...third.body.images];
      assert.deepEqual(
        paged.map((image) => image.id),
        ids.toReversed(),
      );
      assert.equal(third.body.nextCursor, null);

      assert.equal((await list("?all=1")).status, 403);
      const everyone = await list("?all=1", ADMIN);
      assert.deepEqual(
        new Set(everyone.body.images.map((image) => image.ownerId)),
        new Set(["alice", "bob"]),
      );
      const adminOwn = await list("", ADMIN);
      assert.deepEqual(adminOwn.body.images, []);

      assert.equal((await list("?limit=0")).status, 400);
      assert.equal((await list("?cursor=../x")).status, 400);
      const anonymous = await listMedia.handle(mediaRequest("/_media/api/images"));
      assert.equal(anonymous.status, 401);
    } finally {
      await listMedia.close();
    }
  });
});

describe("one image's record", () => {
  const show = (id: string, options: Parameters<typeof mediaRequest>[1]) =>
    media.handle(mediaRequest(`/_media/api/images/${id}`, options));

  test("the owner and any admin get it; other users, strangers and deleted images do not", async () => {
    const image = await uploaded(await makeImage("jpeg", 20, 20), { user: ALICE });

    const byOwner = await show(image.id, { user: ALICE });
    assert.equal(byOwner.status, 200);
    assert.deepEqual(await byOwner.json(), image);

    const byAdmin = await show(image.id, { user: ADMIN });
    assert.equal(byAdmin.status, 200);
    assert.equal(((await byAdmin.json()) as ImageJson).ownerId, "alice");

    assert.equal((await show(image.id, { user: BOB })).status, 403);
    assert.equal((await show(image.id, {})).status, 401);
    assert.equal((await show(image.id, { user: ADMIN, host: PREVIEW_HOST })).status, 404);
    assert.equal((await show("not-an-id", { user: ADMIN })).status, 404);

    await media.handle(
      mediaRequest(`/_media/api/images/${image.id}`, { method: "DELETE", user: ALICE }),
    );
    assert.equal((await show(image.id, { user: ADMIN })).status, 404);
  });
});

describe("deletion", () => {
  const remove = (id: string, options: Parameters<typeof mediaRequest>[1]) =>
    media.handle(mediaRequest(`/_media/api/images/${id}`, { method: "DELETE", ...options }));

  test("only the owner or an admin can delete; a deleted image is gone at once", async () => {
    const jpeg = await makeImage("jpeg", 20, 20);
    const mine = await uploaded(jpeg, { user: ALICE });
    const other = await uploaded(jpeg, { user: ALICE });

    assert.equal((await remove(mine.id, {})).status, 401);
    assert.equal((await remove(mine.id, { user: BOB })).status, 403);
    assert.equal(
      (await remove(mine.id, { user: ALICE, origin: "https://evil.example" })).status,
      403,
    );
    assert.equal((await fetchImage(mine.urls.sm)).status, 200);

    const byOwner = await remove(mine.id, { user: ALICE });
    assert.equal(byOwner.status, 204);
    assert.equal((await fetchImage(mine.urls.sm)).status, 404);
    assert.equal((await fetchImage(mine.urls.original, { method: "HEAD" })).status, 404);
    const cached = await fetchImage(mine.urls.sm, { headers: { "if-none-match": "*" } });
    assert.equal(cached.status, 404);
    assert.equal((await remove(mine.id, { user: ALICE })).status, 404);

    // Soft: the files stay until the purge.
    await stat(imageDir(media.prod.root, mine.id));

    assert.equal((await remove(other.id, { user: ADMIN })).status, 204);
    assert.equal((await fetchImage(other.urls.sm)).status, 404);

    assert.equal((await remove("not-an-id", { user: ADMIN })).status, 404);
    assert.equal((await remove("..%2F..%2Fmedia.db", { user: ADMIN })).status, 404);
  });

  test("deletion on the preview host cannot reach a production image", async () => {
    const image = await uploaded(await makeImage("jpeg", 20, 20), { user: ALICE });
    const response = await remove(image.id, { user: ADMIN, host: PREVIEW_HOST });
    assert.equal(response.status, 404);
    assert.equal((await fetchImage(image.urls.sm)).status, 200);
  });
});

describe("an admin of the preview", () => {
  test("cannot list, read, upload or delete images of the website from either host", async () => {
    const jpeg = await makeImage("jpeg", 20, 20);
    const image = await uploaded(jpeg, { user: ALICE });
    const record = `/_media/api/images/${image.id}`;

    const onApp = [
      mediaRequest("/_media/api/images?all=1", { user: PREVIEW_ADMIN }),
      mediaRequest(record, { user: PREVIEW_ADMIN }),
      mediaRequest(record, { user: PREVIEW_ADMIN, method: "DELETE" }),
      uploadRequest(jpeg, { user: PREVIEW_ADMIN }),
    ];
    for (const request of onApp) {
      assert.equal((await errorOf(request)).status, 401, `${request.method} ${request.url}`);
    }

    const onPreview = { user: PREVIEW_ADMIN, host: PREVIEW_HOST };
    const own = await uploaded(jpeg, onPreview);
    const list = await media.handle(mediaRequest("/_media/api/images?all=1", onPreview));
    const ids = ((await list.json()) as { images: ImageJson[] }).images.map(({ id }) => id);
    assert.ok(ids.includes(own.id));
    assert.ok(!ids.includes(image.id));

    const removal = await media.handle(mediaRequest(record, { ...onPreview, method: "DELETE" }));
    assert.equal(removal.status, 404);
    assert.equal((await fetchImage(image.urls.sm)).status, 200);
    assert.equal((await fetchImage(own.urls.sm)).status, 404);
  });
});

describe("configured limits", () => {
  test("the file limit and the quotas come from the configuration", async () => {
    const limits = { maxFileBytes: 1 * MB, userQuotaBytes: 2 * MB, adminQuotaBytes: 3 * MB };
    const small = await openTestMedia(undefined, limits);
    try {
      const big = new Uint8Array(MB + 1);
      big.set(await makeImage("jpeg", 10, 10));
      const refused = await small.handle(uploadRequest(big, { user: ALICE }));
      assert.equal(refused.status, 413);
      assert.deepEqual(await refused.json(), {
        error: "too_large",
        message: "The file is larger than 1 MB.",
        maxFileBytes: MB,
      });

      const filler = {
        id: "h".repeat(22),
        ownerId: ADMIN.id,
        type: "jpeg",
        width: 1,
        height: 1,
        bytes: 2 * MB,
        created: new Date(),
      };
      assert.equal(small.prod.index.insertWithinQuota(filler, limits.adminQuotaBytes), true);
      const jpeg = await makeImage("jpeg", 20, 20);
      // The admin still has room under 3 MB; a user with as much stored would not.
      assert.equal((await small.handle(uploadRequest(jpeg, { user: ADMIN }))).status, 201);

      const answer = await small.handle(mediaRequest("/_media/api/limits", { origin: null }));
      assert.equal(answer.status, 200);
      assert.deepEqual(await answer.json(), { maxFileBytes: MB, maxPixels: 40_000_000 });
    } finally {
      await small.close();
    }
  });
});

describe("other routes", () => {
  test("healthz answers 200 when both stores answer", async () => {
    const response = await media.handle(new Request("http://127.0.0.1:4400/_media/healthz"));
    assert.equal(response.status, 200);
  });

  test("unknown paths are 404 and wrong methods 405", async () => {
    assert.equal((await fetchImage("/_media/api/other")).status, 404);
    assert.equal((await fetchImage("/elsewhere")).status, 404);
    const put = await media.handle(mediaRequest("/_media/api/images", { method: "PUT" }));
    assert.equal(put.status, 405);
    assert.equal(put.headers.get("allow"), "GET, HEAD, POST");
  });

  test("an unexpected failure is answered 500 without its details", async () => {
    const handle = createRouter({
      hosts: { app: APP_HOST, preview: PREVIEW_HOST },
      stores: { prod: media.prod, dev: media.dev },
      lookUpSession: async () => {
        throw new Error("connect ECONNREFUSED 127.0.0.1:4100");
      },
      limits: DEFAULT_LIMITS,
      now: () => new Date(),
      newId: newImageId,
      hasRoom: async () => true,
    });
    const response = await handle(mediaRequest("/_media/api/images", { user: ALICE }));
    assert.equal(response.status, 500);
    assert.equal(response.headers.get("cache-control"), "no-store");
    assert.doesNotMatch(await response.text(), /ECONNREFUSED|4100/);
  });
});
