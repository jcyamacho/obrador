import { describe, expect, it } from "bun:test";
import { imageIdSchema, imageSrcSet, imageUrl, uploadProblem } from "./media.ts";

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
