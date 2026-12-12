import { describe, expect, it } from "bun:test";
import { noteInputSchema, notePinSchema, noteUpdateSchema } from "./notes.ts";

describe("noteInputSchema", () => {
  it("trims the title and the body", () => {
    const note = noteInputSchema.parse({ title: "  Groceries ", body: " milk\n" });

    expect(note).toEqual({ title: "Groceries", body: "milk" });
  });

  it("rejects a title that is only spaces", () => {
    const result = noteInputSchema.safeParse({ title: "   ", body: "" });

    expect(result.success).toBe(false);
  });

  it("rejects a title over 120 characters", () => {
    const result = noteInputSchema.safeParse({ title: "a".repeat(121), body: "" });

    expect(result.success).toBe(false);
  });

  it("accepts an empty body", () => {
    expect(noteInputSchema.safeParse({ title: "Idea", body: "" }).success).toBe(true);
  });
});

describe("noteUpdateSchema", () => {
  it("requires a valid note id", () => {
    const result = noteUpdateSchema.safeParse({ id: "42", title: "Idea", body: "" });

    expect(result.success).toBe(false);
  });
});

describe("notePinSchema", () => {
  it("accepts only a real boolean", () => {
    const id = "00000000-0000-4000-8000-000000000001";

    expect(notePinSchema.safeParse({ id, pinned: true }).success).toBe(true);
    expect(notePinSchema.safeParse({ id, pinned: 1 }).success).toBe(false);
  });
});
