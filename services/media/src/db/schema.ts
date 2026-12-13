import { index, integer, sqliteTable, text } from "drizzle-orm/sqlite-core";

/**
 * The deployer reads the production file read-only for the panel, with
 * `SELECT count(*), coalesce(sum(bytes), 0) FROM images WHERE deleted IS NULL`:
 * keep those names.
 */
export const images = sqliteTable(
  "images",
  {
    id: text("id").primaryKey(),
    ownerId: text("owner_id").notNull(),
    /** One of `IMAGE_TYPES`: the format of the stored original. */
    type: text("type").notNull(),
    width: integer("width").notNull(),
    height: integer("height").notNull(),
    /** Bytes on disk for the original and its three variants together. */
    bytes: integer("bytes").notNull(),
    created: integer("created", { mode: "timestamp_ms" }).notNull(),
    /** Null while the image is live. */
    deleted: integer("deleted", { mode: "timestamp_ms" }),
  },
  (table) => [
    index("images_owner_created_idx").on(table.ownerId, table.created),
    index("images_created_idx").on(table.created),
    index("images_deleted_idx").on(table.deleted),
  ],
);

export type ImageRow = typeof images.$inferSelect;
