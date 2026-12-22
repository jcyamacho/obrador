import { describe, expect, it } from "bun:test";
import { pageTransitionTypes } from "@/lib/page-transition.ts";

const from = { pathname: "/" };

describe("pageTransitionTypes", () => {
  it("animates a move to another page", () => {
    expect(pageTransitionTypes({ fromLocation: from, pathChanged: true }, false)).toEqual([]);
  });

  it("updates in place when only the search or the data changes", () => {
    expect(pageTransitionTypes({ fromLocation: from, pathChanged: false }, false)).toBe(false);
  });

  it("does not animate the first page of a document", () => {
    expect(pageTransitionTypes({ pathChanged: true }, false)).toBe(false);
  });

  it("does not repeat a move that the browser animated", () => {
    expect(pageTransitionTypes({ fromLocation: from, pathChanged: true }, true)).toBe(false);
  });
});
