export interface UserDeletion {
  block: () => Promise<void>;
  /** Deletes what the app stores about the user and answers with the id of their photo. */
  deleteData: () => Promise<string | null>;
  deleteImage: (imageId: string) => Promise<unknown>;
  deleteAccount: () => Promise<void>;
}

/**
 * Deletes a user from the app, the media service and the auth server.
 *
 * The block comes first because a page that the user still has open would write their profile
 * again. The account goes last, so that after a failure the user is still in the list, blocked,
 * and an admin can repeat the deletion.
 */
export async function deleteUser(deletion: UserDeletion): Promise<void> {
  await deletion.block();

  try {
    const avatarImageId = await deletion.deleteData();

    if (avatarImageId !== null) {
      await deletion.deleteImage(avatarImageId);
    }

    await deletion.deleteAccount();
  } catch (cause) {
    throw new Error("The user is blocked now, but could not be deleted. Try again.", { cause });
  }
}
