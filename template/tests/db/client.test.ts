import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { databasePath, openDatabase } from "@/db/client.ts";
import { applyMigrations } from "@/db/migrations.ts";
import { profiles } from "@/db/schema.ts";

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

  function writeMigrations(folder: string, tags: string[]) {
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
  }

  it("answers with the migrations that it applied, and with none when nothing was pending", () => {
    const folder = join(directory, "pending");
    const library = openDatabase(`file:${join(directory, "pending.db")}`);

    writeMigrations(folder, ["0000_base"]);
    const first = applyMigrations(library, folder);
    writeMigrations(folder, ["0000_base", "0001_rebuild_authors"]);
    const second = applyMigrations(library, folder);
    const third = applyMigrations(library, folder);
    library.$client.close();

    expect(first).toEqual(["0000_base"]);
    expect(second).toEqual(["0001_rebuild_authors"]);
    expect(third).toEqual([]);
  });

  it("keeps the rows that reference a table when a migration rebuilds it", () => {
    const folder = join(directory, "rebuild");
    writeMigrations(folder, Object.keys(migrations));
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
  it("reads a timestamp as a Date and stores it as whole milliseconds", async () => {
    const [ada] = await db.select().from(profiles);
    const stored = db.$client.query("select typeof(created_at) as kind from profiles").get();

    expect(ada?.createdAt).toBeInstanceOf(Date);
    expect(Math.abs((ada?.createdAt.getTime() ?? 0) - Date.now())).toBeLessThan(60_000);
    expect(stored).toEqual({ kind: "integer" });
  });
});
