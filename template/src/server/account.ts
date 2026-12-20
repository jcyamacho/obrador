import { notFound } from "@tanstack/react-router";
import { createServerFn } from "@tanstack/react-start";
import { getRequestHeaders } from "@tanstack/react-start/server";
import { z } from "zod";
import { db } from "@/db";
import { findProfileDetails, saveAvatar, saveProfileDetails } from "@/db/profiles";
import { env } from "@/env";
import { requireSession } from "@/lib/auth";
import { profileDetailsSchema } from "@/lib/account";
import { imageIdSchema } from "@/lib/media";
import { usableImageOwner } from "@/lib/media-ownership";
import { directRequestHost, sessionLookupHeaders } from "@/lib/session";

// The user id always comes from the session. The input never names a user, so one user cannot
// read or change the profile of another.

export const getProfileDetails = createServerFn({ method: "GET" }).handler(async () => {
  const { user } = await requireSession();
  const details = await findProfileDetails(db, user.id);

  if (!details) {
    throw notFound();
  }

  return details;
});

export const updateProfileDetails = createServerFn({ method: "POST" })
  .validator(profileDetailsSchema)
  .handler(async ({ data }) => {
    const { user } = await requireSession();
    const saved = await saveProfileDetails(db, user.id, data);

    if (!saved) {
      throw notFound();
    }
  });

const avatarSchema = z.object({ imageId: imageIdSchema.nullable() });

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
      const owner = await usableImageOwner({
        imageId: data.imageId,
        mediaUrl: env.MEDIA_INTERNAL_URL,
        headers: sessionLookupHeaders(getRequestHeaders(), directRequestHost(env)),
      });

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
