import assert from "node:assert/strict";
import { test } from "bun:test";
import { DEFAULT_PAGE_SIZE, encodeCursor, MAX_PAGE_SIZE, pageQuerySchema } from "@/http/paging.ts";

const parse = (query: string) => {
  const parsed = pageQuerySchema.safeParse(Object.fromEntries(new URLSearchParams(query)));
  return parsed.success ? parsed.data : null;
};

test("defaults, limits and the admin flag", () => {
  assert.deepEqual(parse(""), { limit: DEFAULT_PAGE_SIZE, cursor: null, all: false });
  assert.deepEqual(parse(`limit=${MAX_PAGE_SIZE}&all=1`), {
    limit: MAX_PAGE_SIZE,
    cursor: null,
    all: true,
  });
  assert.equal(parse("all=true")?.all, false);
  for (const limit of ["0", "-1", "1.5", "x", String(MAX_PAGE_SIZE + 1)]) {
    assert.equal(parse(`limit=${limit}`), null, limit);
  }
});

test("a cursor round-trips and a malformed one is refused", () => {
  const cursor = { created: 1_900_000_000_000, id: "AbCdEfGhIjKlMnOpQrSt_-" };
  assert.deepEqual(parse(`cursor=${encodeCursor(cursor)}`)?.cursor, cursor);
  for (const value of ["", "1.short", "x.AbCdEfGhIjKlMnOpQrSt_-", "1.../../../../../../.."]) {
    assert.equal(parse(`cursor=${encodeURIComponent(value)}`), null, value);
  }
});
