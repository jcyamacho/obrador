import assert from "node:assert/strict";
import { Database as SqliteDatabase } from "bun:sqlite";
import { afterAll, test } from "bun:test";
import { join } from "node:path";
import { openTestMedia } from "../../test-support.ts";
import { openDatabase } from "@/storage/db/client.ts";

const media = await openTestMedia();
afterAll(() => media.close());

const EXPECTED = { journal_mode: "wal", busy_timeout: 5000, foreign_keys: 1 };

function pragmas(connection: SqliteDatabase) {
  const read = (name: string) => {
    const row = connection.query(`PRAGMA ${name}`).get();
    return typeof row === "object" && row !== null ? Object.values(row)[0] : undefined;
  };
  return {
    journal_mode: read("journal_mode"),
    busy_timeout: read("busy_timeout"),
    foreign_keys: read("foreign_keys"),
  };
}

test("the store connection has the pragmas, also inside a transaction, and WAL is in the file", () => {
  const { sqlite } = openDatabase(join(media.mediaDir, "pragmas.db"));
  try {
    assert.deepEqual(pragmas(sqlite), EXPECTED);
    assert.deepEqual(sqlite.transaction(() => pragmas(sqlite)).immediate(), EXPECTED);
  } finally {
    sqlite.close();
  }

  for (const store of [media.prod, media.dev]) {
    const other = new SqliteDatabase(join(store.root, "media.db"), { readonly: true });
    try {
      assert.equal(pragmas(other).journal_mode, "wal");
    } finally {
      other.close();
    }
  }
});

test("the deployer's usage query reads live images only", () => {
  const row = (id: string, bytes: number) => ({
    id,
    ownerId: "alice",
    type: "png",
    width: 1,
    height: 1,
    bytes,
    created: new Date(),
  });
  media.prod.index.insertWithinQuota(row("a".repeat(22), 100), Number.MAX_SAFE_INTEGER);
  media.prod.index.insertWithinQuota(row("b".repeat(22), 50), Number.MAX_SAFE_INTEGER);
  media.prod.index.markDeleted("b".repeat(22), new Date());

  const reader = new SqliteDatabase(join(media.prod.root, "media.db"), { readonly: true });
  try {
    const usage = reader
      .query("SELECT count(*), coalesce(sum(bytes), 0) FROM images WHERE deleted IS NULL")
      .values();
    assert.deepEqual(usage, [[1, 100]]);
  } finally {
    reader.close();
  }
});
