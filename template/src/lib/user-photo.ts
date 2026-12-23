export interface PhotoDeletion {
  /** The id of the user's photo, or null. */
  readPhoto: () => Promise<string | null>;
  /** Answers whether the image is gone. */
  deleteImage: (imageId: string) => Promise<boolean>;
}

/** Deletes the photo of a user from the media service, when they have one. */
export async function deleteUserPhoto({ readPhoto, deleteImage }: PhotoDeletion): Promise<void> {
  const photoId = await readPhoto();

  if (photoId === null) {
    return;
  }

  const deleted = await deleteImage(photoId);

  if (!deleted) {
    throw new Error("The media service did not delete the user's photo.");
  }
}
