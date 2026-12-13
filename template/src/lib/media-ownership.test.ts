import { describe, expect, it } from "bun:test";
import { callerOwnsImage, type ListRequest } from "./media-ownership.ts";

// A stand-in for the media service: it knows which images each cookie owns and pages its list.
function fakeMediaService(owned: Record<string, string[]>, pageSize = 2) {
  const calls: { url: string; headers: Record<string, string> }[] = [];

  const fetch: ListRequest = async (url, init) => {
    const headers = Object.fromEntries(init.headers);
    calls.push({ url: url.toString(), headers });
    const images = owned[headers.cookie ?? ""];

    if (!images) {
      return Response.json({ error: "unauthorized" }, { status: 401 });
    }

    const start = Number(url.searchParams.get("cursor") ?? 0);
    const page = images.slice(start, start + pageSize).map((id) => ({ id }));
    const nextCursor = start + pageSize < images.length ? String(start + pageSize) : null;

    return Response.json({ images: page, nextCursor });
  };

  return { fetch, calls };
}

const mediaUrl = "http://127.0.0.1:4400";
const as = (cookie: string) =>
  new Headers({ cookie, "x-forwarded-host": "app.example.com", "x-forwarded-proto": "https" });

describe("callerOwnsImage", () => {
  const owned = { "session=ada": ["a1", "a2", "a3"], "session=bo": ["b1"] };

  it("is true for an image the caller uploaded, also beyond the first page", async () => {
    const service = fakeMediaService(owned);

    expect(
      await callerOwnsImage({ imageId: "a1", mediaUrl, headers: as("session=ada"), ...service }),
    ).toBe(true);
    expect(
      await callerOwnsImage({ imageId: "a3", mediaUrl, headers: as("session=ada"), ...service }),
    ).toBe(true);
  });

  it("is false for another user's image and for an id nobody has", async () => {
    const service = fakeMediaService(owned);

    expect(
      await callerOwnsImage({ imageId: "b1", mediaUrl, headers: as("session=ada"), ...service }),
    ).toBe(false);
    expect(
      await callerOwnsImage({ imageId: "zz", mediaUrl, headers: as("session=ada"), ...service }),
    ).toBe(false);
  });

  it("is false when the caller has no session at the media service", async () => {
    const service = fakeMediaService(owned);

    expect(
      await callerOwnsImage({ imageId: "a1", mediaUrl, headers: as("session=gone"), ...service }),
    ).toBe(false);
  });

  it("asks for the caller's own list, with the caller's cookie and public host", async () => {
    const service = fakeMediaService(owned);

    await callerOwnsImage({ imageId: "b1", mediaUrl, headers: as("session=bo"), ...service });

    expect(service.calls).toEqual([
      {
        url: "http://127.0.0.1:4400/_media/api/images",
        headers: {
          cookie: "session=bo",
          "x-forwarded-host": "app.example.com",
          "x-forwarded-proto": "https",
        },
      },
    ]);
  });

  it("fails loudly when the media service is broken, instead of guessing", async () => {
    const broken: ListRequest = async () => new Response("down", { status: 502 });
    const question = { imageId: "a1", mediaUrl, headers: as("session=ada"), fetch: broken };

    await expect(callerOwnsImage(question)).rejects.toThrow("502");
  });
});
