import assert from "node:assert/strict";
import { Database as SqliteDatabase } from "bun:sqlite";
import { afterAll, test } from "bun:test";
import { sql } from "drizzle-orm";
import { openTestDatabase } from "../test-database.ts";
import { account, user } from "@/db/schema.ts";

const database = await openTestDatabase();
const { sqlite, db } = database;

afterAll(() => database.close());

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

test("the pragmas are set on the connection and still hold after the migrations", () => {
  assert.deepEqual(pragmas(sqlite), EXPECTED);
});

test("the pragmas hold inside a transaction", () => {
  const insideNative = sqlite.transaction(() => pragmas(sqlite)).immediate();
  assert.deepEqual(insideNative, EXPECTED);

  const insideDrizzle = db.transaction(
    (tx) => ({
      busy: tx.values<[number]>(sql`PRAGMA busy_timeout`),
      foreignKeys: tx.values<[number]>(sql`PRAGMA foreign_keys`),
    }),
    { behavior: "immediate" },
  );
  assert.deepEqual(insideDrizzle, { busy: [[5000]], foreignKeys: [[1]] });
});

test("WAL is stored in the file, so another process that opens it gets it too", () => {
  const other = new SqliteDatabase(database.path, { readonly: true });
  try {
    assert.equal(pragmas(other).journal_mode, "wal");
  } finally {
    other.close();
  }
});

test("foreign keys are enforced: no orphan rows, and deleting a user removes its accounts", () => {
  const orphan = { id: "a0", accountId: "x", providerId: "credential", userId: "missing" };
  // Depending on the driver, Drizzle throws the SQLite error or wraps it as the cause.
  const isForeignKeyError = (error: unknown) =>
    error instanceof Error &&
    /FOREIGN KEY constraint failed/.test(`${error.message} ${String(error.cause)}`);
  assert.throws(() => db.insert(account).values(orphan).run(), isForeignKeyError);

  db.insert(user).values({ id: "u1", name: "Ada", email: "ada@example.com" }).run();
  db.insert(account)
    .values({ ...orphan, id: "a1", userId: "u1" })
    .run();
  db.delete(user)
    .where(sql`${user.id} = 'u1'`)
    .run();
  assert.deepEqual(db.select().from(account).all(), []);
});

test("booleans and dates survive the round trip through integer columns", () => {
  const before = Date.now();
  const banExpires = new Date("2031-02-03T04:05:06.789Z");
  db.insert(user).values({ id: "u2", name: "Bo", email: "bo@example.com", banExpires }).run();
  const row = db
    .select()
    .from(user)
    .where(sql`${user.id} = 'u2'`)
    .get();

  assert.equal(row?.emailVerified, false);
  assert.equal(row?.mustChangePassword, false);
  assert.deepEqual(row?.banExpires, banExpires);
  // The SQL default must be in milliseconds, like the dates Better Auth writes.
  const createdAt = row?.createdAt.getTime() ?? 0;
  assert.ok(createdAt >= before - 1000 && createdAt <= Date.now() + 1000, String(createdAt));
});
