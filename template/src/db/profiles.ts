import { eq } from "drizzle-orm";
import type { ProfileDetails } from "../lib/account.ts";
import type { AppDatabase } from "./client.ts";
import { profiles } from "./schema.ts";

// Queries on `profiles`. Each takes the database and the id of the user it acts for, so the
// caller decides whose row is touched and a test can run the query against its own file.

export async function findProfileDetails(
  db: AppDatabase,
  userId: string,
): Promise<ProfileDetails | undefined> {
  const [details] = await db
    .select({ bio: profiles.bio, phone: profiles.phone })
    .from(profiles)
    .where(eq(profiles.id, userId));

  return details;
}

/** Returns false when the user has no profile row. */
export async function saveProfileDetails(
  db: AppDatabase,
  userId: string,
  details: ProfileDetails,
): Promise<boolean> {
  const updated = await db
    .update(profiles)
    .set({ bio: details.bio, phone: details.phone, updatedAt: new Date() })
    .where(eq(profiles.id, userId))
    .returning({ id: profiles.id });

  return updated.length > 0;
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
