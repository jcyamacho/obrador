import { z } from "zod";

// The app has no access to the media service's database. To learn who owns an image, the server
// asks the service for that one image with the caller's cookies. The service answers only to
// the image's owner and to admins. This is the only place that asks.

const requestTimeoutMs = 5000;

const imageSchema = z.object({ ownerId: z.string() });

/** The part of `fetch` this module uses. A test passes its own. */
export type ImageRequest = (
  url: URL,
  init: { headers: Headers; signal: AbortSignal },
) => Promise<Response>;

export interface ImageQuestion {
  imageId: string;
  /** Base URL of the media service, reached without the proxy. */
  mediaUrl: string;
  /** The caller's cookie and public host, as for the session lookup. */
  headers: Headers;
  fetch?: ImageRequest;
}

/**
 * The id of the user who uploaded `imageId`, when the caller may use the image: the caller
 * uploaded it, or the caller is an admin. Null for an image the caller may not use, a deleted
 * image, an id nobody has, or a caller without a session.
 */
export async function usableImageOwner(question: ImageQuestion): Promise<string | null> {
  const { imageId, mediaUrl, headers, fetch: request = fetch } = question;
  const url = new URL(`/_media/api/images/${encodeURIComponent(imageId)}`, mediaUrl);
  const response = await request(url, { headers, signal: AbortSignal.timeout(requestTimeoutMs) });

  if (response.status === 401 || response.status === 403 || response.status === 404) {
    return null;
  }

  if (!response.ok) {
    throw new Error(`The media service answered ${response.status} to the image lookup.`);
  }

  const image = imageSchema.parse(await response.json());

  return image.ownerId;
}
