import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { eq } from "drizzle-orm";
import { databasePath, openDatabase } from "./client.ts";
import { applyMigrations } from "./migrations.ts";
import { notes, profiles } from "./schema.ts";

// These tests run against a real SQLite file with the committed migrations applied, so they
// also fail when a migration no longer matches the schema.
const directory = mkdtempSync(join(tmpdir(), "obrador-app-db-"));
let db: ReturnType<typeof openDatabase>;

beforeAll(async () => {
  db = openDatabase(`file:${join(directory, "app.db")}`);
  applyMigrations(db, "./drizzle");
  await db.insert(profiles).values({ id: "u1", name: "Ada", email: "ada@example.com" });
});

afterAll(() => {
  db.$client.close();
  rmSync(directory, { recursive: true, force: true });
});

function connectionSettings() {
  const sqlite = db.$client;
  const rows = [
    sqlite.query("PRAGMA journal_mode").get(),
    sqlite.query("PRAGMA busy_timeout").get(),
    sqlite.query("PRAGMA foreign_keys").get(),
  ];

  return Object.assign({}, ...rows);
}

const expectedSettings = { journal_mode: "wal", timeout: 5000, foreign_keys: 1 };

describe("databasePath", () => {
  it.each([
    ["file:/data/db/dev/app.db", "/data/db/dev/app.db"],
    ["file:///data/db/dev/app.db", "/data/db/dev/app.db"],
    ["file:app.db", "app.db"],
  ])("reads %s as %s", (url, path) => {
    expect(databasePath(url)).toBe(path);
  });
});

describe("openDatabase", () => {
  it("applies the shared-file settings to the connection", () => {
    expect(connectionSettings()).toEqual(expectedSettings);
  });

  it("keeps the settings inside a transaction and after the migrations", () => {
    const inTransaction = db.transaction(() => connectionSettings());

    expect(inTransaction).toEqual(expectedSettings);
  });

  it("rejects a row that references a missing profile", async () => {
    const insertOrphan = async () => {
      await db.insert(notes).values({ ownerId: "nobody", title: "Orphan" });
    };

    await expect(insertOrphan()).rejects.toThrow();
  });
});

describe("applyMigrations", () => {
  // The second migration is what drizzle-kit writes to change a column of `authors`: a rebuild.
  const migrations = {
    "0000_base": [
      "CREATE TABLE authors (id text PRIMARY KEY NOT NULL, age integer)",
      "CREATE TABLE books (id text PRIMARY KEY NOT NULL, author_id text NOT NULL REFERENCES authors(id) ON DELETE cascade)",
      "INSERT INTO authors (id) VALUES ('a1')",
      "INSERT INTO books (id, author_id) VALUES ('b1', 'a1')",
    ],
    "0001_rebuild_authors": [
      "PRAGMA foreign_keys=OFF",
      "CREATE TABLE __new_authors (id text PRIMARY KEY NOT NULL, age text)",
      "INSERT INTO __new_authors (id, age) SELECT id, age FROM authors",
      "DROP TABLE authors",
      "ALTER TABLE __new_authors RENAME TO authors",
      "PRAGMA foreign_keys=ON",
    ],
  };

  it("keeps the rows that reference a table when a migration rebuilds it", () => {
    const folder = join(directory, "rebuild");
    const tags = Object.keys(migrations);
    const entries = tags.map((tag, idx) => ({
      idx,
      version: "6",
      when: idx + 1,
      tag,
      breakpoints: true,
    }));
    mkdirSync(join(folder, "meta"), { recursive: true });
    writeFileSync(join(folder, "meta", "_journal.json"), JSON.stringify({ entries }));
    for (const [tag, statements] of Object.entries(migrations)) {
      writeFileSync(join(folder, `${tag}.sql`), statements.join(";\n--> statement-breakpoint\n"));
    }
    const library = openDatabase(`file:${join(directory, "library.db")}`);

    applyMigrations(library, folder);

    const books = library.$client.query("select id from books").all();
    const foreignKeys = library.$client.query("PRAGMA foreign_keys").get();
    library.$client.close();
    expect(books).toEqual([{ id: "b1" }]);
    expect(foreignKeys).toEqual({ foreign_keys: 1 });
  });
});

describe("column types", () => {
  it("stores ids, booleans and timestamps in the forms the code works with", async () => {
    const before = Date.now();
    const [created] = await db.insert(notes).values({ ownerId: "u1", title: "Types" }).returning();

    expect(created?.id).toMatch(/^[0-9a-f-]{36}$/);
    expect(created?.pinned).toBe(false);
    expect(created?.createdAt).toBeInstanceOf(Date);
    expect(created?.createdAt.getTime()).toBeGreaterThanOrEqual(before - 1000);
    expect(created?.createdAt.getTime()).toBeLessThanOrEqual(Date.now() + 1000);
  });

  it("writes the database default as whole milliseconds", () => {
    const stored = db.$client.query("select typeof(created_at) as kind from notes limit 1").get();

    expect(stored).toEqual({ kind: "integer" });
  });

  it("removes a profile's notes with the profile", async () => {
    await db.insert(profiles).values({ id: "u2", name: "Bo", email: "bo@example.com" });
    await db.insert(notes).values({ ownerId: "u2", title: "Goes with Bo", pinned: true });

    await db.delete(profiles).where(eq(profiles.id, "u2"));

    const left = await db.select().from(notes).where(eq(notes.ownerId, "u2"));
    expect(left).toEqual([]);
  });
});
