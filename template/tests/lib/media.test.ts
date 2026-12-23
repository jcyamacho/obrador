import { afterEach, describe, expect, it } from "bun:test";
import { deleteImage, imageIdSchema, imageSrcSet, imageUrl, uploadImage } from "@/lib/media.ts";

const id = "Zx3k9_Qw-7LmN2pR8sT1uV";

describe("imageUrl and imageSrcSet", () => {
  it("builds the address of a variant", () => {
    expect(imageUrl(id, "md")).toBe(`/_media/${id}/md`);
    expect(imageUrl(id, "original")).toBe(`/_media/${id}/original`);
  });

  it("lists the three sizes with their widths", () => {
    expect(imageSrcSet(id)).toBe(
      `/_media/${id}/sm 320w, /_media/${id}/md 800w, /_media/${id}/lg 1600w`,
    );
  });
});

describe("imageIdSchema", () => {
  it("accepts a URL-safe id", () => {
    expect(imageIdSchema.safeParse(id).success).toBe(true);
  });

  it.each(["", "short", "../../etc/passwd", "abc/def-ghi_jkl-mno-pqr", `${id}?all=1`, `${id} `])(
    "rejects %j",
    (value) => {
      expect(imageIdSchema.safeParse(value).success).toBe(false);
    },
  );
});

describe("uploadImage", () => {
  const realFetch = globalThis.fetch;

  afterEach(() => {
    globalThis.fetch = realFetch;
  });

  async function problemOfRefusal(refusal: Response): Promise<string | null> {
    const answer = async (input: string | URL | Request) =>
      String(input).endsWith("/limits") ? new Response("down", { status: 503 }) : refusal;
    globalThis.fetch = answer as typeof fetch;

    const result = await uploadImage(new File(["x"], "photo.jpg"));
    return result.ok ? null : result.problem;
  }

  it("names the installation's file limit when the service refuses a file as too large", async () => {
    const body = { error: "too_large", message: "Text of the service", maxFileBytes: 5242880 };

    expect(await problemOfRefusal(Response.json(body, { status: 413 }))).toContain("5 MB");
  });

  it("tells apart two refusals that have the same status", async () => {
    const tooLarge = Response.json({ error: "too_large" }, { status: 413 });
    const tooManyPixels = Response.json({ error: "too_many_pixels" }, { status: 413 });

    expect(await problemOfRefusal(tooLarge)).not.toBe(await problemOfRefusal(tooManyPixels));
  });

  it("shows the general text for a code that it does not know and for an answer without one", async () => {
    const unknownCode = { error: "new_code", message: "Text of the service" };
    const withoutCode = new Response("Bad Gateway", { status: 502 });

    const general = await problemOfRefusal(withoutCode);

    expect(general).toBeString();
    expect(await problemOfRefusal(Response.json(unknownCode, { status: 400 }))).toBe(general);
  });
});

describe("deleteImage", () => {
  const realFetch = globalThis.fetch;

  afterEach(() => {
    globalThis.fetch = realFetch;
  });

  it.each([
    [204, true],
    [404, true],
    [403, false],
    [500, false],
  ])("on status %i answers that the image is gone: %p", async (status, gone) => {
    const answer = async () => new Response(null, { status });
    globalThis.fetch = answer as unknown as typeof fetch;

    expect(await deleteImage("image-0000000000000")).toBe(gone);
  });
});
