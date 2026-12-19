import assert from "node:assert/strict";
import { test } from "bun:test";
import { cp, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openTestDatabase } from "../test-database.ts";
import { MIGRATIONS_FOLDER, runMigrations } from "@/db/migrate.ts";
import { account, session, user } from "@/db/schema.ts";

// What drizzle-kit generates when a column of `user` changes in a way SQLite
// cannot alter in place (here: `role` becomes NOT NULL with a default).
const REBUILD_USER = `PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE \`__new_user\` (
	\`id\` text PRIMARY KEY NOT NULL,
	\`name\` text NOT NULL,
	\`email\` text NOT NULL,
	\`email_verified\` integer DEFAULT false NOT NULL,
	\`image\` text,
	\`created_at\` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	\`updated_at\` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	\`role\` text DEFAULT 'user' NOT NULL,
	\`banned\` integer DEFAULT false,
	\`ban_reason\` text,
	\`ban_expires\` integer,
	\`must_change_password\` integer DEFAULT false
);
--> statement-breakpoint
INSERT INTO \`__new_user\`("id", "name", "email", "email_verified", "image", "created_at", "updated_at", "role", "banned", "ban_reason", "ban_expires", "must_change_password") SELECT "id", "name", "email", "email_verified", "image", "created_at", "updated_at", "role", "banned", "ban_reason", "ban_expires", "must_change_password" FROM \`user\`;--> statement-breakpoint
DROP TABLE \`user\`;--> statement-breakpoint
ALTER TABLE \`__new_user\` RENAME TO \`user\`;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
CREATE UNIQUE INDEX \`user_email_unique\` ON \`user\` (\`email\`);`;

type Journal = { entries: { idx: number; version: string; when: number; tag: string }[] };

/** A copy of the real migrations folder with one more migration at the end. */
async function folderWithNextMigration(tag: string, sql: string): Promise<string> {
  const folder = await mkdtemp(join(tmpdir(), "obrador-auth-migrations-"));
  await cp(MIGRATIONS_FOLDER, folder, { recursive: true });

  const journalPath = join(folder, "meta", "_journal.json");
  const journal: Journal = JSON.parse(await readFile(journalPath, "utf8"));
  const last = journal.entries.at(-1);
  assert.ok(last);
  const next = { ...last, idx: last.idx + 1, when: last.when + 1, tag, breakpoints: true };
  await writeFile(journalPath, JSON.stringify({ ...journal, entries: [...journal.entries, next] }));
  await writeFile(join(folder, `${tag}.sql`), sql);
  return folder;
}

async function seededDatabase() {
  const database = await openTestDatabase();
  const { db } = database;
  db.insert(user).values({ id: "u1", name: "Ada", email: "ada@example.com", role: "admin" }).run();
  db.insert(account)
    .values({ id: "a1", accountId: "u1", providerId: "credential", userId: "u1", password: "hash" })
    .run();
  db.insert(session)
    .values({ id: "s1", token: "token-1", userId: "u1", expiresAt: new Date("2031-01-01") })
    .run();
  return database;
}

function foreignKeys(database: Awaited<ReturnType<typeof openTestDatabase>>): unknown {
  return database.sqlite.query("PRAGMA foreign_keys").values()[0]?.[0];
}

test("a migration that rebuilds the user table keeps its accounts and sessions", async () => {
  const database = await seededDatabase();
  const folder = await folderWithNextMigration("0001_rebuild_user", REBUILD_USER);
  try {
    const orphans = runMigrations(database.sqlite, database.db, folder);
    assert.deepEqual(orphans, []);

    const { db } = database;
    assert.equal(db.select().from(user).get()?.email, "ada@example.com");
    assert.equal(db.select().from(account).all().length, 1);
    assert.equal(db.select().from(session).all().length, 1);

    // Foreign keys are enforced again once the migrations are done.
    assert.equal(foreignKeys(database), 1);
    db.delete(user).run();
    assert.equal(db.select().from(session).all().length, 0);
  } finally {
    await database.close();
    await rm(folder, { recursive: true, force: true });
  }
});

test("orphan rows left by a migration are reported by table and do not stop the start", async () => {
  const database = await seededDatabase();
  const folder = await folderWithNextMigration("0001_orphans", "DELETE FROM `user`;");
  try {
    const orphans = runMigrations(database.sqlite, database.db, folder);
    const byTable = orphans.toSorted((a, b) => a.table.localeCompare(b.table));
    assert.deepEqual(byTable, [
      { table: "account", rows: 1 },
      { table: "session", rows: 1 },
    ]);
    assert.equal(foreignKeys(database), 1);
  } finally {
    await database.close();
    await rm(folder, { recursive: true, force: true });
  }
});

test("a migration that fails is rolled back and foreign keys come back on", async () => {
  const database = await seededDatabase();
  const broken = "DELETE FROM `account`;--> statement-breakpoint\nNOT VALID SQL;";
  const folder = await folderWithNextMigration("0001_broken", broken);
  try {
    assert.throws(() => runMigrations(database.sqlite, database.db, folder));
    assert.equal(database.db.select().from(account).all().length, 1);
    assert.equal(foreignKeys(database), 1);
  } finally {
    await database.close();
    await rm(folder, { recursive: true, force: true });
  }
});
