import { describe, expect, it } from "bun:test";
import { deleteUserPhoto } from "@/lib/user-photo.ts";

function recordedDeletion(photoId: string | null, gone = true) {
  const asked: string[] = [];
  const deletion = {
    readPhoto: async () => photoId,
    deleteImage: async (imageId: string) => {
      asked.push(imageId);
      return gone;
    },
  };

  return { asked, deletion };
}

describe("deleteUserPhoto", () => {
  it("deletes the photo", async () => {
    const { asked, deletion } = recordedDeletion("photo-1");

    await deleteUserPhoto(deletion);

    expect(asked).toEqual(["photo-1"]);
  });

  it("asks for no image when the user had no photo", async () => {
    const { asked, deletion } = recordedDeletion(null);

    await deleteUserPhoto(deletion);

    expect(asked).toEqual([]);
  });

  it("fails when the photo stays", async () => {
    const { deletion } = recordedDeletion("photo-1", false);

    await expect(deleteUserPhoto(deletion)).rejects.toThrow("did not delete the user's photo");
  });
});
