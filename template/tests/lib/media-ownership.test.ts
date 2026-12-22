import { describe, expect, it } from "bun:test";
import { type ImageRequest, usableImageOwner } from "@/lib/media-ownership.ts";

// A stand-in for the media service: it knows each image's owner and which cookie is an admin,
// and answers the image lookup as the service does.
function fakeMediaService() {
  const owners: Record<string, string> = { a1: "ada", b1: "bo" };
  const users: Record<string, { id: string; isAdmin: boolean }> = {
    "session=ada": { id: "ada", isAdmin: false },
    "session=bo": { id: "bo", isAdmin: false },
    "session=root": { id: "root", isAdmin: true },
  };
  const calls: { url: string; headers: Record<string, string> }[] = [];

  const fetch: ImageRequest = async (url, init) => {
    const headers = Object.fromEntries(init.headers);
    calls.push({ url: url.toString(), headers });
    const user = users[headers.cookie ?? ""];

    if (!user) {
      return Response.json({ error: "unauthenticated" }, { status: 401 });
    }

    const id = url.pathname.split("/").at(-1) ?? "";
    const ownerId = owners[id];

    if (!ownerId) {
      return Response.json({ error: "not_found" }, { status: 404 });
    }

    if (ownerId !== user.id && !user.isAdmin) {
      return Response.json({ error: "forbidden" }, { status: 403 });
    }

    return Response.json({ id, ownerId });
  };

  return { fetch, calls };
}

const mediaUrl = "http://127.0.0.1:4400";
const as = (cookie: string) =>
  new Headers({ cookie, "x-forwarded-host": "app.example.com", "x-forwarded-proto": "https" });
const ask = (imageId: string, cookie: string, service = fakeMediaService()) =>
  usableImageOwner({ imageId, mediaUrl, headers: as(cookie), fetch: service.fetch });

describe("usableImageOwner", () => {
  it("names the caller for an image the caller uploaded", async () => {
    expect(await ask("a1", "session=ada")).toBe("ada");
  });

  it("names the uploader when an admin asks about someone else's image", async () => {
    expect(await ask("a1", "session=root")).toBe("ada");
  });

  it("is null for another user's image, an unknown id and a caller without a session", async () => {
    expect(await ask("b1", "session=ada")).toBeNull();
    expect(await ask("zz", "session=root")).toBeNull();
    expect(await ask("a1", "session=gone")).toBeNull();
  });

  it("asks for that one image, with the caller's cookie and public host", async () => {
    const service = fakeMediaService();

    await ask("b1", "session=bo", service);

    expect(service.calls).toEqual([
      {
        url: "http://127.0.0.1:4400/_media/api/images/b1",
        headers: {
          cookie: "session=bo",
          "x-forwarded-host": "app.example.com",
          "x-forwarded-proto": "https",
        },
      },
    ]);
  });

  it("fails loudly when the media service is broken, instead of guessing", async () => {
    const broken: ImageRequest = async () => new Response("down", { status: 502 });
    const question = { imageId: "a1", mediaUrl, headers: as("session=ada"), fetch: broken };

    await expect(usableImageOwner(question)).rejects.toThrow("502");
  });
});
