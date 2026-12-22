import { describe, expect, it } from "bun:test";
import { saveImageChange } from "@/lib/image-change.ts";

const lostAnswer = async () => {
  throw new TypeError("Failed to fetch");
};

describe("saveImageChange", () => {
  it("names the image the server replaced, even when the page showed an older one", async () => {
    const result = await saveImageChange({
      previousImageId: "stale",
      nextImageId: "new",
      save: async () => ({ previousImageId: "old" }),
      readStored: lostAnswer,
    });

    expect(result).toEqual({ saved: true, unusedImageId: "old" });
  });

  it("names no image when the same one is stored again", async () => {
    const result = await saveImageChange({
      previousImageId: "same",
      nextImageId: "same",
      save: async () => ({ previousImageId: "same" }),
      readStored: lostAnswer,
    });

    expect(result).toEqual({ saved: true, unusedImageId: null });
  });

  it("names no image when the save failed, because the server may still store the new one", async () => {
    const result = await saveImageChange({
      previousImageId: "old",
      nextImageId: "new",
      save: lostAnswer,
      readStored: async () => "old",
    });

    expect(result).toEqual({ saved: false, unusedImageId: null });
  });

  it("keeps the new image when it was stored but the answer got lost", async () => {
    const result = await saveImageChange({
      previousImageId: "old",
      nextImageId: "new",
      save: lostAnswer,
      readStored: async () => "new",
    });

    expect(result).toEqual({ saved: true, unusedImageId: "old" });
  });

  it("names no image when nobody can tell which one is stored", async () => {
    const result = await saveImageChange({
      previousImageId: "old",
      nextImageId: "new",
      save: lostAnswer,
      readStored: lostAnswer,
    });

    expect(result).toEqual({ saved: false, unusedImageId: null });
  });
});
