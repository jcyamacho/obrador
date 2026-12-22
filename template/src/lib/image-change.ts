export interface ImageChange {
  /** The image the page showed before the change. */
  previousImageId: string | null;
  /** The image to store, or null to remove the current one. */
  nextImageId: string | null;
  /** Stores `nextImageId` and answers with the id it replaced. */
  save: () => Promise<{ previousImageId: string | null }>;
  /** Asks the server which image is stored now. */
  readStored: () => Promise<string | null>;
}

export interface ImageChangeResult {
  saved: boolean;
  /** The image the change left without a use, for the caller to delete. */
  unusedImageId: string | null;
}

/**
 * Stores an image id and says which image can be deleted afterwards.
 *
 * A failed call does not prove that nothing was stored: the answer can get lost after the server
 * wrote the id, or while it still works on the request. So after a failure the stored id decides
 * whether the change was saved. When another id is stored, or none can be read, no image is named
 * as unused: the server may still write the new id, and an image that only takes up storage does
 * less harm than a page that points to a deleted one.
 */
export async function saveImageChange(change: ImageChange): Promise<ImageChangeResult> {
  const { previousImageId, nextImageId, save, readStored } = change;

  try {
    const replaced = await save();
    return savedResult(replaced.previousImageId, nextImageId);
  } catch {
    // The stored id decides below.
  }

  try {
    const storedImageId = await readStored();

    return storedImageId === nextImageId
      ? savedResult(previousImageId, nextImageId)
      : { saved: false, unusedImageId: null };
  } catch {
    return { saved: false, unusedImageId: null };
  }
}

function savedResult(replacedId: string | null, nextImageId: string | null): ImageChangeResult {
  return { saved: true, unusedImageId: replacedId === nextImageId ? null : replacedId };
}
