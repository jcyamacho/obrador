import { sql } from "drizzle-orm";
import { index, integer, sqliteTable, text } from "drizzle-orm/sqlite-core";

// SQLite stores a point in time as an integer. `timestamp_ms` keeps milliseconds since the epoch
// in the database and gives the code a `Date`. The default lives in the database, so a row
// inserted by a migration or by an older release gets a value too.
const now = sql`(cast(unixepoch('subsecond') * 1000 as integer))`;

const timestamps = {
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().default(now),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull().default(now),
};

// One row per auth user, keyed by the auth user id. The auth database is out of reach for the
// app, so app tables reference `profiles.id` instead of the auth user table.
export const profiles = sqliteTable("profiles", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  email: text("email").notNull(),
  ...timestamps,
});

export const notes = sqliteTable(
  "notes",
  {
    // SQLite has no UUID type or generator: the id is text and the code creates it.
    id: text("id")
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    ownerId: text("owner_id")
      .notNull()
      .references(() => profiles.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    body: text("body").notNull().default(""),
    // SQLite has no boolean type: the column holds 0 or 1 and the code sees a boolean.
    pinned: integer("pinned", { mode: "boolean" }).notNull().default(false),
    ...timestamps,
  },
  (table) => [index("notes_owner_id_idx").on(table.ownerId)],
);
