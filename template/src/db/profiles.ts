import { eq } from "drizzle-orm";
import type { AppDatabase } from "./client.ts";
import { profiles } from "./schema.ts";

// Queries on `profiles`. Each takes the database and the id of the user it acts for, so the
// caller decides whose row is touched and a test can run the query against its own file.

/** The columns of a profile that are copies of what the auth server holds. */
export type ProfileIdentity = Pick<typeof profiles.$inferSelect, "id" | "name" | "email">;

/**
 * Creates the user's row, or updates its copies of the name and the email, and returns the
 * user's avatar.
 *
 * SQLite allows one writer at a time, and this runs on every session lookup. Reading first
 * keeps requests with an unchanged profile from taking the write lock at all. The read also
 * brings the avatar, which every signed-in page shows in its header.
 */
export async function syncProfile(
  db: AppDatabase,
  identity: ProfileIdentity,
): Promise<string | null> {
  const [stored] = await db
    .select({ name: profiles.name, email: profiles.email, avatar: profiles.avatarImageId })
    .from(profiles)
    .where(eq(profiles.id, identity.id));
  const avatarImageId = stored?.avatar ?? null;

  if (stored?.name === identity.name && stored.email === identity.email) {
    return avatarImageId;
  }

  await db
    .insert(profiles)
    .values(identity)
    .onConflictDoUpdate({
      target: profiles.id,
      set: { name: identity.name, email: identity.email, updatedAt: new Date() },
    });

  return avatarImageId;
}

/** The id of the user's avatar, or null when there is no avatar or no row. */
export async function readAvatar(db: AppDatabase, userId: string): Promise<string | null> {
  const [stored] = await db
    .select({ avatarImageId: profiles.avatarImageId })
    .from(profiles)
    .where(eq(profiles.id, userId));

  return stored?.avatarImageId ?? null;
}

/**
 * Deletes the user's row. A table that references `profiles.id` decides with `onDelete` what
 * happens to its own rows: without it, a user who has rows there cannot be deleted.
 */
export async function deleteProfile(db: AppDatabase, userId: string): Promise<void> {
  await db.delete(profiles).where(eq(profiles.id, userId));
}

/**
 * Sets or clears the user's avatar and returns the id it replaced, so that the caller can have
 * the old image deleted. Returns undefined when the user has no profile row.
 */
export async function saveAvatar(
  db: AppDatabase,
  userId: string,
  imageId: string | null,
): Promise<{ previousImageId: string | null } | undefined> {
  const [before] = await db
    .select({ previousImageId: profiles.avatarImageId })
    .from(profiles)
    .where(eq(profiles.id, userId));

  if (!before) {
    return undefined;
  }

  await db
    .update(profiles)
    .set({ avatarImageId: imageId, updatedAt: new Date() })
    .where(eq(profiles.id, userId));

  return before;
}
