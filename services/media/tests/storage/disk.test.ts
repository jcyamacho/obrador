import assert from "node:assert/strict";
import { tmpdir } from "node:os";
import { test } from "bun:test";
import { hasRoomForUploads, volumeHasRoom } from "@/storage/disk.ts";

const GB = 1024 ** 3;

test("uploads stop at a tenth of a small volume and at 2 GB of a large one", () => {
  assert.equal(hasRoomForUploads(5 * GB, 0.6 * GB), true);
  assert.equal(hasRoomForUploads(5 * GB, 0.4 * GB), false);
  assert.equal(hasRoomForUploads(500 * GB, 3 * GB), true);
  assert.equal(hasRoomForUploads(500 * GB, 1 * GB), false);
});

test("the figures of a real volume can be read", async () => {
  assert.equal(typeof (await volumeHasRoom(tmpdir())), "boolean");
});
