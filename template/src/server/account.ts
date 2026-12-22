import { notFound } from "@tanstack/react-router";
import { createServerFn } from "@tanstack/react-start";
import { db } from "@/db";
import { saveAvatar } from "@/db/profiles";
import { avatarSchema } from "@/lib/account";
import { requireSession } from "@/server/auth";
import { getUsableImageOwner } from "@/server/media.server";

// The user id always comes from the session. The input never names a user, so one user cannot
// read or change the profile of another.

/**
 * Sets the caller's avatar to an image they uploaded, or clears it with null. An id is only
 * text until the media service confirms that the image is the caller's: without that check a
 * user could point their profile at any image whose id they have seen. An admin may use any
 * image, but an avatar is personal, so it must still be the caller's own upload.
 */
export const updateAvatar = createServerFn({ method: "POST" })
  .validator(avatarSchema)
  .handler(async ({ data }) => {
    const { user } = await requireSession();

    if (data.imageId) {
      const owner = await getUsableImageOwner(data.imageId);

      if (owner !== user.id) {
        throw new Error("That image is not one of your uploads.");
      }
    }

    const saved = await saveAvatar(db, user.id, data.imageId);

    if (!saved) {
      throw notFound();
    }

    return saved;
  });
