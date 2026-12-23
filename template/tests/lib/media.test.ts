import { afterEach, describe, expect, it } from "bun:test";
import {
  deleteImage,
  imageIdSchema,
  imageSrcSet,
  imageUrl,
  uploadImage,
  uploadProblem,
} from "@/lib/media.ts";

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

describe("uploadProblem", () => {
  it.each([
    [413, "too-large"],
    [415, "unsupported-type"],
    [422, "unreadable"],
    [507, "quota"],
    [409, "quota"],
    [401, "signed-out"],
    [403, "not-allowed"],
    [500, "failed"],
    [0, "failed"],
  ] as const)("reads status %i as %s", (status, kind) => {
    const problem = uploadProblem(status);

    expect(problem.kind).toBe(kind);
    expect(problem.message).not.toContain(String(status));
  });
});

describe("uploadImage", () => {
  const realFetch = globalThis.fetch;

  afterEach(() => {
    globalThis.fetch = realFetch;
  });

  it("names the installation's file limit when the service refuses a file as too large", async () => {
    const answer = async (input: string | URL | Request) => {
      const url = String(input);

      if (url.endsWith("/limits")) {
        return new Response("down", { status: 503 });
      }

      return Response.json(
        { error: "too_large", message: "The file is larger than 5 MB.", maxFileBytes: 5242880 },
        { status: 413 },
      );
    };
    globalThis.fetch = answer as typeof fetch;

    const result = await uploadImage(new File(["x"], "photo.jpg"));

    expect(result).toEqual({
      ok: false,
      problem: {
        kind: "too-large",
        message: "This file is larger than 5 MB. Choose a smaller image.",
      },
    });
  });

  it("tells an image with too many pixels apart from a file that is too large", async () => {
    const answer = async (input: string | URL | Request) => {
      const url = String(input);

      if (url.endsWith("/limits")) {
        return new Response("down", { status: 503 });
      }

      return Response.json(
        { error: "too_many_pixels", message: "The image is larger than 40 megapixels." },
        { status: 413 },
      );
    };
    globalThis.fetch = answer as typeof fetch;

    const result = await uploadImage(new File(["x"], "photo.png"));

    expect(result.ok ? null : result.problem.kind).toBe("unreadable");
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
