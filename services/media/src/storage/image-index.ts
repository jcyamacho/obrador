import type { Database as SqliteDatabase } from "bun:sqlite";
import { and, desc, eq, isNotNull, isNull, lt, or, sql, sum } from "drizzle-orm";
import type { Database } from "./db/client.ts";
import { type ImageRow, images } from "./db/schema.ts";
import { fitsQuota } from "./quota.ts";

/** Position after which the next page starts, in the newest-first order. */
export type Cursor = { created: number; id: string };

export type NewImage = Omit<ImageRow, "deleted">;

export type ImageQuery = { ownerId: string | null; cursor: Cursor | null; limit: number };

/** The `media.db` of one store. Only live images are visible to the reads. */
export type ImageIndex = ReturnType<typeof createImageIndex>;

export function createImageIndex(sqlite: SqliteDatabase, db: Database) {
  const usedBytes = (ownerId: string): number => {
    const row = db
      .select({ total: sum(images.bytes) })
      .from(images)
      .where(and(eq(images.ownerId, ownerId), isNull(images.deleted)))
      .get();
    return Number(row?.total ?? 0);
  };

  return {
    usedBytes,

    /**
     * Records an image when the owner's live images and this one fit in
     * `quotaBytes`. The check and the insert share one immediate transaction,
     * so two uploads at once cannot both pass on the same remaining space.
     */
    insertWithinQuota(image: NewImage, quotaBytes: number): boolean {
      return sqlite
        .transaction(() => {
          if (!fitsQuota(usedBytes(image.ownerId), image.bytes, quotaBytes)) {
            return false;
          }
          db.insert(images).values(image).run();
          return true;
        })
        .immediate();
    },

    findLive(id: string): ImageRow | undefined {
      return db
        .select()
        .from(images)
        .where(and(eq(images.id, id), isNull(images.deleted)))
        .get();
    },

    /** Live images, newest first; of one owner, or of everyone when `ownerId` is null. */
    list(query: ImageQuery): ImageRow[] {
      const after =
        query.cursor === null
          ? undefined
          : or(
              lt(images.created, new Date(query.cursor.created)),
              and(
                eq(images.created, new Date(query.cursor.created)),
                lt(images.id, query.cursor.id),
              ),
            );
      const owner = query.ownerId === null ? undefined : eq(images.ownerId, query.ownerId);
      return db
        .select()
        .from(images)
        .where(and(isNull(images.deleted), owner, after))
        .orderBy(desc(images.created), desc(images.id))
        .limit(query.limit)
        .all();
    },

    markDeleted(id: string, at: Date): void {
      db.update(images)
        .set({ deleted: at })
        .where(and(eq(images.id, id), isNull(images.deleted)))
        .run();
    },

    deletedBefore(cutoff: Date): string[] {
      const rows = db
        .select({ id: images.id })
        .from(images)
        .where(and(isNotNull(images.deleted), lt(images.deleted, cutoff)))
        .all();
      return rows.map((row) => row.id);
    },

    /** The owner's oldest deleted images, past the newest ones that fit in `keepBytes`. */
    deletedBeyond(ownerId: string, keepBytes: number): string[] {
      const rows = db
        .select({ id: images.id, bytes: images.bytes })
        .from(images)
        .where(and(eq(images.ownerId, ownerId), isNotNull(images.deleted)))
        .orderBy(desc(images.deleted), desc(images.id))
        .all();

      let kept = 0;
      const firstBeyond = rows.findIndex((row) => {
        kept += row.bytes;
        return kept > keepBytes;
      });
      return firstBeyond === -1 ? [] : rows.slice(firstBeyond).map((row) => row.id);
    },

    remove(id: string): void {
      db.delete(images).where(eq(images.id, id)).run();
    },

    ping(): void {
      db.run(sql`select 1`);
    },
  };
}
