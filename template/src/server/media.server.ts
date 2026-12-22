import { env } from "@/env";
import { usableImageOwner } from "@/lib/media-ownership";
import { callerHeaders } from "@/server/caller-headers.server";

/**
 * The id of the user who uploaded `imageId`, or null when the caller may not use the image. An
 * admin may use any image, so for data that belongs to one user, compare the id with the
 * caller's. Call it from a server function or a server route.
 */
export function getUsableImageOwner(imageId: string): Promise<string | null> {
  return usableImageOwner({
    imageId,
    mediaUrl: env.MEDIA_INTERNAL_URL,
    headers: callerHeaders(),
  });
}
