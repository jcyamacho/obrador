import { sql } from "drizzle-orm";
import { integer, sqliteTable, text } from "drizzle-orm/sqlite-core";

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
  // Copies of what the auth server holds, refreshed on every session lookup.
  name: text("name").notNull(),
  email: text("email").notNull(),
  // Owned by the app. Placeholders: replace them with the fields this site needs.
  bio: text("bio"),
  phone: text("phone"),
  // The id of an image in the media service. The file itself never enters this database.
  avatarImageId: text("avatar_image_id"),
  ...timestamps,
});
