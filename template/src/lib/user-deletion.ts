import { z } from "zod";
import { texts } from "@/i18n/texts";

/** Input of the server functions that act on a user whose account is being deleted. */
export const deletedUserSchema = z.object({ userId: z.string().min(1) });

export interface UserDeletion {
  block: () => Promise<void>;
  /**
   * Deletes the images that belong only to the user, and throws when one stays. Leave it out when
   * the website stores no such images.
   */
  deleteImages?: () => Promise<void>;
  /** Deletes what the app stores about the user. */
  deleteData: () => Promise<void>;
  deleteAccount: () => Promise<void>;
}

/**
 * Deletes a user from the app, the media service and the auth server.
 *
 * The block comes first because a page that the user still has open would write their profile
 * again. The images go before the data, because the data holds the only record of their ids. The
 * account goes last, so that after a failure the user is still in the list, blocked, and an admin
 * can repeat the deletion.
 */
export async function deleteUser(deletion: UserDeletion): Promise<void> {
  await deletion.block();

  try {
    await deletion.deleteImages?.();
    await deletion.deleteData();
    await deletion.deleteAccount();
  } catch (cause) {
    throw new Error(texts().userAdministration.deleteFailed, { cause });
  }
}
