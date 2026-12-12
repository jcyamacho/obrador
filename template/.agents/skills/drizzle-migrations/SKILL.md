---
name: drizzle-migrations
description: How to change the SQLite schema in this app with Drizzle so that a deploy cannot break the running release. Read before adding, changing, renaming or removing a table, column, index or constraint, before writing a data migration, and when a migration fails with a SQLite ALTER TABLE error or bun run db:generate stops at a prompt.
---

# Schema changes and migrations (SQLite)

The database is one SQLite file, opened through `bun:sqlite` and Drizzle's bun-sqlite driver.
The schema uses `drizzle-orm/sqlite-core`. Postgres types and functions (`pgTable`, `uuid()`,
`timestamp()`, `boolean()`, `now()`, `gen_random_uuid()`) do not exist here.

## Why the order matters

A deploy applies pending migrations to the production database first and starts the new code
after that. Until the new release is healthy, the previous release keeps serving traffic
against the migrated database. A rollback switches back to the old code and does not undo a
migration. So after every migration, the code of the previous release must still work.

## Steps for every change

1. Edit `src/db/schema.ts`. It is the only place where the schema is defined.
2. Run `bun run db:generate --name <what_changed>`, for example `--name add_project_archived_at`.
   It needs no database. It writes one SQL file and updates `drizzle/meta/`.
3. Read the generated SQL. Check it against the two tables below.
4. Run `bun run db:migrate`. It applies the migration to the development database, which holds
   rows from the seed. Several SQLite errors only appear on a table that has rows, so this step
   is the test. A failed migration is rolled back as a whole.
5. Commit `src/db/schema.ts` and everything new in `drizzle/` together.

Never do these:

- Edit, rename or delete a file in `drizzle/`, including `drizzle/meta/`. To correct a
  migration that was committed, add a new one.
- Run `drizzle-kit push`. It changes a database without a migration file.
- Change the schema from app code.

If a migration you just generated is wrong and not committed yet, discard it with git instead
of editing it, then fix the schema and generate again:

```sh
git restore drizzle && git clean -fd drizzle
```

If that migration was already applied to the development database, or the database ends up in
a state you cannot explain, run `obrador db reset-dev`. It deletes the file, applies all
migrations and loads the seed.

## What SQLite's `ALTER TABLE` can do

SQLite changes a table in place only in a few ways. For everything else, drizzle-kit writes a
table rebuild: it creates `__new_<table>`, copies every row, drops the old table and renames
the new one.

| Change | Generated SQL | Limits |
| --- | --- | --- |
| New table, new index | `CREATE TABLE`, `CREATE INDEX` | None. |
| New nullable column | `ALTER TABLE … ADD` | None. |
| New `NOT NULL` column with a constant default | `ALTER TABLE … ADD` | The default must be a constant (`0`, `''`, `false`). An expression default, such as the timestamp default of this schema, fails on a table with rows. |
| New `NOT NULL` column without a default | `ALTER TABLE … ADD` | Fails on a table with rows. Give it a default or make it nullable. |
| Drop a column | `ALTER TABLE … DROP COLUMN` | SQLite refuses while an index, a foreign key, a unique constraint or the primary key uses the column. Remove its index from the schema in the same change, and drizzle-kit drops the index first. |
| Change a column's type, default or nullability; add or change a foreign key or the primary key | Table rebuild | See below. |

### Table rebuilds

- Dropping the old table deletes every row that references it with `ON DELETE CASCADE`,
  unless foreign keys are off for the run. The `PRAGMA foreign_keys=OFF` line that drizzle-kit
  writes into the file does not do that: SQLite ignores it inside the transaction a migration
  runs in. `bun run db:migrate` and the deployer switch foreign keys off themselves before
  they start and check afterwards that no row references a missing one. So apply migrations
  only through those two, never by running the SQL in another way, and leave the generated
  lines as they are.
- SQLite has one writer at a time. A rebuild holds the write lock while it copies the table, so
  on a large table the running release cannot write until it finishes. Requests that wait
  longer than five seconds fail.
- A rebuild changes the table for the previous release as much as any other change. The
  compatibility table below applies to the result of the rebuild.

### When `bun run db:generate` stops at a prompt

If one change removes a column and adds another in the same table, drizzle-kit asks whether it
is a rename and fails with `Interactive prompts require a TTY terminal`. Do not try to answer
it. Split the change: add the new column and generate, then remove the old column in a later
change and generate again. That is also the order the two-deploy rule needs.

## What is safe in one deploy

| Change | Safe in one deploy? | How |
| --- | --- | --- |
| New table | Yes | |
| New column that is nullable or has a constant default | Yes | The old code ignores it. |
| New index | Yes | |
| Drop a column or table | No | Deploy 1: stop reading and writing it. Deploy 2: drop it. |
| Rename a column or table | No | Add the new one, copy the data, switch the code, drop the old one in a later deploy. |
| Change a column type | No | Add a new column, copy the data, switch the code, drop the old column later. |
| Make a column `NOT NULL`, add a unique index or a foreign key to existing data | Only when the old code already satisfies it | Fill or fix the existing rows in an earlier migration. |
| Make a column nullable, remove a constraint, change a default | Yes | It is a rebuild, so mind the write lock on large tables. |

## Removing or renaming in two deploys

Deploy 1 (expand): add the new column, write to both columns, read from the new one, and copy
existing rows in a data migration. Tell the user this step must be published before the next
one can be written.

Deploy 2 (contract), only after deploy 1 is live: remove the old column from
`src/db/schema.ts` and generate the migration. Once it is published, no running code uses the
old column.

## Data migrations

To change rows instead of structure, create an empty migration and write the SQL yourself:

```sh
bun run db:generate --custom --name backfill_project_slug
```

This is the one case where you write a file in `drizzle/`: fill in the new, empty file before
you commit it, and never touch it afterwards. Write SQLite SQL, and separate statements with a
line that contains only `--> statement-breakpoint`.

## Column types

SQLite stores integers, reals, text and blobs. Use these forms, which are the ones the existing
tables use:

| Value | Column | In code |
| --- | --- | --- |
| Id | `text("id").primaryKey().$defaultFn(() => crypto.randomUUID())` | `string`. SQLite cannot generate a UUID, so the code does. |
| Point in time | `integer("created_at", { mode: "timestamp_ms" })` | `Date`. Stored as milliseconds since the epoch. |
| Boolean | `integer("archived", { mode: "boolean" }).notNull().default(false)` | `boolean`. Stored as 0 or 1. |
| Fixed set of strings | `text("status", { enum: ["draft", "sent"] })` | A union type. SQLite does not enforce it, so validate input with Zod. |
| Structured value | `text("settings", { mode: "json" }).$type<Settings>()` | The parsed value. |
| Money | `integer("price_cents")` | `number` of the smallest unit. Do not store money as a real. |

## Conventions for tables

- Tables that belong to a user have an `owner_id` (or similar) column that references
  `profiles.id`. The auth database cannot be joined or referenced.
- Use `snake_case` names in the database and `camelCase` property names in the schema.
- Foreign keys are enforced. Say what happens on delete (`onDelete: "cascade"` or
  `"restrict"`) for every reference.
- Add an index for every column you filter or join on. SQLite does not index a foreign key
  column by itself.
- Add example rows for a new table to `src/db/seed.ts`, written so the script can run twice.
