export interface UserDeletion {
  block: () => Promise<void>;
  /** The id of the user's photo, or null. */
  readPhoto: () => Promise<string | null>;
  /** Answers whether the image is gone. */
  deleteImage: (imageId: string) => Promise<boolean>;
  /** Deletes what the app stores about the user. */
  deleteData: () => Promise<void>;
  deleteAccount: () => Promise<void>;
}

/**
 * Deletes a user from the app, the media service and the auth server.
 *
 * The block comes first because a page that the user still has open would write their profile
 * again. The photo goes before the data, because the data holds the only record of its id. The
 * account goes last, so that after a failure the user is still in the list, blocked, and an admin
 * can repeat the deletion.
 */
export async function deleteUser(deletion: UserDeletion): Promise<void> {
  await deletion.block();

  try {
    const photoId = await deletion.readPhoto();

    if (photoId !== null) {
      const deleted = await deletion.deleteImage(photoId);

      if (!deleted) {
        throw new Error("The media service did not delete the user's photo.");
      }
    }

    await deletion.deleteData();
    await deletion.deleteAccount();
  } catch (cause) {
    throw new Error("The user is blocked now, but could not be deleted. Try again.", { cause });
  }
}
