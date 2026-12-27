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
   is the test. A migration that fails with a SQL error is rolled back as a whole. If instead
   it reports that rows now reference a row that does not exist, the migration was applied
   and broke foreign keys. A deploy would apply it too and only warn. Discard the migration
   as described below, run `obrador db reset-dev`, and fix those rows in an earlier data
   migration before you generate the change again.
5. Commit `src/db/schema.ts` and everything new in `drizzle/` together.

The one exception is the step that stops using a column before it is dropped: it changes
`src/db/schema.ts` without generating, as "Removing or renaming over several deploys" describes.

Never edit, rename or delete a file in `drizzle/`, including `drizzle/meta/`. To correct a
migration that was committed, add a new one. The only exception is a migration that failed in a
deploy, which the next section describes.

If a migration you just generated is wrong and not committed yet, discard it with git instead
of editing it, then fix the schema and generate again:

```sh
git restore drizzle && git clean -fd drizzle
```

This discards every migration that is not committed, and git cannot bring them back. Run
`git status drizzle` first. If one of them is a data migration that you still need, copy its SQL to
a place outside `drizzle/`, and create it again afterwards.

If that migration was already applied to the development database, or the database ends up in
a state you cannot explain, run `obrador db reset-dev`. It deletes the file, applies all
migrations and loads the seed.

### When a migration fails in a deploy

Read `obrador logs --deploy` to see which step failed.

If the migration step failed, production applied none of the pending migrations: they run in one
transaction. A new migration cannot correct the one that failed, because the failed one runs first
and fails again. Take it out instead:

1. Revert the commit of the failed migration, and the commits of all the migrations after it.
2. Run `obrador db reset-dev`.
3. Correct the cause. If rows of the live site caused the failure, such as duplicates under a new
   unique index, write a data migration that fixes those rows first.
4. Make the schema changes again, and generate their migrations as in the steps above.

If the backup step failed because the database would skip a migration, that migration is older than
the newest one that production has applied. This happens when a migration is generated on a branch
and merged after a newer one was published. Nothing was applied. A migration gets its date when it is
generated, so take it out and generate it again, with the same four steps.

If a later step failed, production has applied the migrations. Leave them as they are, and correct
them with a new one.

## What SQLite's `ALTER TABLE` can do

SQLite changes a table in place only in a few ways. For everything else, drizzle-kit writes a
table rebuild: it creates `__new_<table>`, copies every row, drops the old table and renames
the new one.

| Change | Generated SQL | Limits |
| --- | --- | --- |
| New table, new index | `CREATE TABLE`, `CREATE INDEX` | None. |
| New nullable column | `ALTER TABLE … ADD` | A default, if it has one, must be a constant. |
| New `NOT NULL` column with a constant default | `ALTER TABLE … ADD` | The default must be a constant (`0`, `''`, `false`). An expression default, such as the timestamp default of this schema, fails on a table with rows. |
| New `NOT NULL` column without a default | `ALTER TABLE … ADD` | Fails on a table with rows. Give it a default or make it nullable. |
| Drop a column | `ALTER TABLE … DROP COLUMN` | Remove the column's indexes from the schema in the same change. drizzle-kit drops them, and a `.unique()` index, before the column. A column with a foreign key is dropped by a table rebuild instead. |
| Change a column's type, default or nullability; add a foreign key to an existing column; change a foreign key or the primary key | Table rebuild | See below. |

Add a column with a foreign key in two migrations: generate the column without `.references()`
first, then add `.references()` and generate again. Both can go in one deploy. In a single migration,
drizzle-kit leaves out `ON DELETE`. The database then refuses to delete a row that others
reference, whatever `onDelete` says in the schema, and no later `bun run db:generate` corrects it.

### Table rebuilds

- Never add a column in the same migration as a change that rebuilds its table. The rebuild reads
  the new column from the old table, where it does not exist. SQLite reports no error and stores
  the column's name as its value in every row. Generate the rebuild first, then add the column and
  generate again. Both migrations can go in one deploy.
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
it. Split the change: add the new column now, and remove the old one in later deploys, as
"Removing or renaming over several deploys" describes.

## What is safe in one deploy

| Change | Safe in one deploy? | How |
| --- | --- | --- |
| New table | Yes | |
| New column that is nullable or has a constant default | Yes | The old code ignores it. |
| New index | Yes | |
| Drop a column or table | No | Stop using it in one deploy, drop it in a later one. See below. |
| Rename a column or table | No | Add the new one and copy the data, stop using the old one, then drop it. See below. |
| Change a column type | No | Rename it through a new column of the new type. See below. |
| Make a column `NOT NULL`, add a unique index or a foreign key to existing data | Only when the old code already satisfies it | Fill or fix the existing rows in an earlier migration. |
| Make a column nullable, remove a constraint, change a default | Yes | It is a rebuild, so it holds the write lock while it copies a large table. |

## Removing or renaming over several deploys

Drizzle names every column of `src/db/schema.ts` in each insert, and in each select that does
not list its columns. So code stops using a column only when the column is gone from
`src/db/schema.ts`, and a migration that drops a column breaks the previous release while that
release's schema still has it.

Each step below is its own deploy. Write a step only after the previous one is live, and tell
the user that each step must be published before the next one can be written.

To drop a column:

1. If the column is `NOT NULL` without a default, make it nullable and publish that change.
   Otherwise the inserts of the next step fail, because they leave the column out.
2. Remove the column from `src/db/schema.ts` and from the code. Do not run
   `bun run db:generate` in this step, and make no other schema change in it, because
   generating now would write the drop. The database keeps the column, and the snapshot in
   `drizzle/meta/` still has it.
3. Run `bun run db:generate --name drop_<table>_<column>`. It writes the drop.

To rename a column, or to change its type through a new column:

1. Generate up to three migrations, in this order:
   - If the old column is `NOT NULL` without a default, make it nullable.
   - Add the new column. Make it nullable, so that an empty value means that the row still has to
     be copied.
   - Copy the existing rows in a data migration.

   In the code, write both columns. Read the new one, and fall back to the old one when the new one
   is empty.
2. Remove the old column from `src/db/schema.ts` and from the code, as in step 2 above. Copy the rows
   again in a data migration with `--custom`, which leaves the snapshot as it was. This copy is
   required: during the last deploy, the previous release still wrote only the old column, and the
   next step deletes it. Copy every row where the two columns differ, not only those where the new one
   is empty, because the previous release can also have changed a row that was already copied:

   ```sql
   UPDATE projects SET title = name WHERE title IS NOT name;
   ```

   When the type changes, use the converted old value in both places. After `bun run db:migrate`,
   check in the development database that no row differs. Run no other `bun run db:generate`.
3. Run `bun run db:generate` to write the drop, as in step 3 above. If the new column must be
   `NOT NULL`, change that in this step or later.

A table that no code uses can stay in `src/db/schema.ts`, because Drizzle only names it in the
queries that use it. To drop a table, remove the code that uses it in one deploy, then remove
it from `src/db/schema.ts` and generate the drop in a later deploy. Rename a table like a
column: add the new table, write both, then drop the old one.

## Data migrations

To change rows instead of structure, create an empty migration and write the SQL yourself:

```sh
bun run db:generate --custom --name backfill_project_slug
```

This is the one case where you write a file in `drizzle/`: fill in the new, empty file before
you commit it, and never touch it afterwards. Write SQLite SQL, and separate statements with a
line that contains only `--> statement-breakpoint`.

## Column types

SQLite stores integers, reals, text and blobs. Use these forms:

| Value | Column | In code |
| --- | --- | --- |
| Id | `text("id").primaryKey().$defaultFn(() => crypto.randomUUID())` | `string`. SQLite cannot generate a UUID, so the code does. |
| Point in time | `integer("created_at", { mode: "timestamp_ms" })` | `Date`. Stored as milliseconds since the epoch. |
| Boolean | `integer("archived", { mode: "boolean" }).notNull().default(false)` | `boolean`. Stored as 0 or 1. |
| Fixed set of strings | `text("status", { enum: ["draft", "sent"] })` | A union type. SQLite does not enforce it, so validate input with Zod. |
| Structured value | `text("settings", { mode: "json" }).$type<Settings>()` | The parsed value. |
| Money | `integer("price_cents")` | `number` of the smallest unit. Do not store money as a real. |

## Conventions for tables

- In a table that belongs to a user, name the column that references `profiles.id`
  `owner_id`, or a name as clear.
- Use `snake_case` names in the database and `camelCase` property names in the schema.
- Say what happens on delete for every reference: `onDelete: "cascade"` deletes the row,
  `"set null"` on a nullable column keeps it without the reference, and `"restrict"` refuses the
  deletion. Do not use `"restrict"` for `profiles.id`: an admin could not delete a user who has rows
  in the table.
- Add an index for every column you filter or join on. SQLite does not index a foreign key
  column by itself.
- Add example rows for a new table to `src/db/seed.ts`, written so the script can run twice. Then run
  `bun run db:seed`, because `bun run db:migrate` does not load them, and the next migration of an
  empty table is not really tested.
