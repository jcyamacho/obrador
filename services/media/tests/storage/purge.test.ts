import assert from "node:assert/strict";
import { afterAll, test } from "bun:test";
import { mkdir, readdir, stat, utimes } from "node:fs/promises";
import { join } from "node:path";
import { imageDir, writeImageFiles } from "@/storage/files.ts";
import { newImageId } from "@/storage/ids.ts";
import { purgeCutoff, purgeStore } from "@/storage/purge.ts";
import type { Store } from "@/storage/stores.ts";
import { openTestMedia } from "../test-support.ts";

const media = await openTestMedia();
afterAll(() => media.close());

const DAY = 24 * 60 * 60 * 1000;
const now = new Date("2031-06-01T12:00:00Z");

async function storedImage(store: Store, deletedDaysAgo: number | null): Promise<string> {
  const id = newImageId();
  await writeImageFiles(store.root, id, new Map([["original.png", new Uint8Array([1])]]));
  const row = {
    id,
    ownerId: "alice",
    type: "png",
    width: 1,
    height: 1,
    bytes: 1,
    created: new Date(0),
  };
  store.index.insertWithinQuota(row, Number.MAX_SAFE_INTEGER);
  if (deletedDaysAgo !== null) {
    store.index.markDeleted(id, new Date(now.getTime() - deletedDaysAgo * DAY));
  }
  return id;
}

const exists = (path: string) =>
  stat(path).then(
    () => true,
    () => false,
  );

test("the cutoff is 30 days before now", () => {
  assert.deepEqual(purgeCutoff(now), new Date("2031-05-02T12:00:00Z"));
});

test("only images deleted more than 30 days ago lose their files and their row", async () => {
  const live = await storedImage(media.prod, null);
  const recent = await storedImage(media.prod, 29);
  const expired = await storedImage(media.prod, 31);
  const otherStore = await storedImage(media.dev, 31);

  const removed = await purgeStore(media.prod.root, media.prod.index, now);

  assert.equal(removed, 1);
  assert.equal(await exists(imageDir(media.prod.root, expired)), false);
  assert.deepEqual(media.prod.index.deletedBefore(new Date(now.getTime() + DAY)), [recent]);
  assert.equal(await exists(imageDir(media.prod.root, live)), true);
  assert.equal(await exists(imageDir(media.prod.root, recent)), true);
  assert.ok(media.prod.index.findLive(live));
  assert.equal(await exists(imageDir(media.dev.root, otherStore)), true);

  assert.equal(await purgeStore(media.prod.root, media.prod.index, now), 0);
});

test("staging left by a crashed upload goes after an hour; a running one stays", async () => {
  const incoming = join(media.prod.root, ".incoming");
  const stale = join(incoming, "stale");
  const running = join(incoming, "running");
  await mkdir(stale, { recursive: true });
  await mkdir(running, { recursive: true });
  const twoHoursAgo = new Date(now.getTime() - 2 * 60 * 60 * 1000);
  await utimes(stale, twoHoursAgo, twoHoursAgo);
  await utimes(running, now, now);

  await purgeStore(media.prod.root, media.prod.index, now);
  assert.deepEqual(await readdir(incoming), ["running"]);
});
