import { describe, expect, it } from "bun:test";
import { findMatch, userListPage, userListSearchSchema, userPageSize } from "@/lib/user-list.ts";

describe("userListSearchSchema", () => {
  it("ignores a value that is not valid and keeps the others", () => {
    expect(userListSearchSchema.parse({ email: 123, page: 2 })).toEqual({ page: 2 });
    expect(userListSearchSchema.parse({ email: "ada", page: 0 })).toEqual({ email: "ada" });
  });
});

describe("userListPage", () => {
  it("gives the positions of a full page and of a last page that is not full", () => {
    const total = userPageSize * 2 + 1;

    expect(userListPage(2, total)).toEqual({
      page: 2,
      pageCount: 3,
      first: userPageSize + 1,
      last: userPageSize * 2,
    });
    expect(userListPage(3, total)).toMatchObject({ first: total, last: total });
  });

  it("adds no empty page when the last one is exactly full", () => {
    expect(userListPage(1, userPageSize).pageCount).toBe(1);
  });

  it("goes to the last page that exists when the requested one is past the end", () => {
    expect(userListPage(3, userPageSize * 2).page).toBe(2);
  });

  it("shows a single page when no user matches", () => {
    expect(userListPage(4, 0)).toEqual({ page: 1, pageCount: 1, first: 0, last: 0 });
  });
});

describe("findMatch", () => {
  it("finds a part of an email in upper or lower case and keeps the original text", () => {
    expect(findMatch("ada.Demo@example.com", "dEMO")).toEqual({
      before: "ada.",
      match: "Demo",
      after: "@example.com",
    });
  });

  it("finds nothing without a search or when the text does not contain it", () => {
    expect(findMatch("ada@example.com", "")).toBeNull();
    expect(findMatch("ada@example.com", "demo")).toBeNull();
  });
});
