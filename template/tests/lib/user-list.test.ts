import { describe, expect, it } from "bun:test";
import { userListPage, userPageSize } from "@/lib/user-list.ts";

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
