import { z } from "zod";

// The app has no access to the media service's database. To learn whether an image belongs to
// a user, the server asks the service for that user's own images, with the user's cookies, and
// looks for the id. This is the only place that does so.

const requestTimeoutMs = 5000;
// Enough for an image uploaded a moment ago, which the service lists first, and a bound on how
// much one request to the app can make the service work.
const maxPages = 5;

const listSchema = z.object({
  images: z.array(z.object({ id: z.string() })),
  nextCursor: z.string().nullish(),
});

/** The part of `fetch` this module uses. A test passes its own. */
export type ListRequest = (
  url: URL,
  init: { headers: Headers; signal: AbortSignal },
) => Promise<Response>;

export interface OwnershipQuestion {
  imageId: string;
  /** Base URL of the media service, reached without the proxy. */
  mediaUrl: string;
  /** The caller's cookie and public host, as for the session lookup. */
  headers: Headers;
  fetch?: ListRequest;
}

/** True when the media service lists `imageId` among the caller's own images. */
export async function callerOwnsImage(question: OwnershipQuestion): Promise<boolean> {
  const { imageId, mediaUrl, headers, fetch: request = fetch } = question;
  let cursor: string | null = null;

  for (let page = 0; page < maxPages; page += 1) {
    const url = new URL("/_media/api/images", mediaUrl);

    if (cursor) {
      url.searchParams.set("cursor", cursor);
    }

    const response = await request(url, { headers, signal: AbortSignal.timeout(requestTimeoutMs) });

    // Without a session the service answers 401: nobody is signed in, so nobody owns the image.
    if (response.status === 401 || response.status === 403) {
      return false;
    }

    if (!response.ok) {
      throw new Error(`The media service answered ${response.status} to the image list.`);
    }

    const list = listSchema.parse(await response.json());

    if (list.images.some((image) => image.id === imageId)) {
      return true;
    }

    if (!list.nextCursor) {
      return false;
    }

    cursor = list.nextCursor;
  }

  return false;
}
