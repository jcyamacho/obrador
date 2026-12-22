import { describe, expect, it } from "bun:test";
import {
  defaultDockPosition,
  dockPositionAfterKey,
  dockPositionAt,
  parseDockPosition,
} from "@/lib/dock-position.ts";

const dock = { width: 100, height: 40 };
const area = { width: 500, height: 240 };

describe("dockPositionAt", () => {
  it("gives the corner as a share of the free space", () => {
    expect(dockPositionAt({ x: 100, y: 150 }, dock, area)).toEqual({ x: 0.25, y: 0.75 });
  });

  it("keeps a dock that is dragged out of the window at its edge", () => {
    expect(dockPositionAt({ x: -80, y: 900 }, dock, area)).toEqual({ x: 0, y: 1 });
  });

  it("stays at the start of a window that is smaller than the dock", () => {
    expect(dockPositionAt({ x: 20, y: 20 }, dock, { width: 90, height: 40 })).toEqual({
      x: 0,
      y: 0,
    });
  });
});

describe("dockPositionAfterKey", () => {
  it("moves with the arrow keys and stops at the edges", () => {
    expect(dockPositionAfterKey({ x: 0.5, y: 0.5 }, "ArrowLeft")).toEqual({ x: 0.45, y: 0.5 });
    expect(dockPositionAfterKey({ x: 0.5, y: 0.99 }, "ArrowDown")).toEqual({ x: 0.5, y: 1 });
  });

  it("ignores every other key", () => {
    expect(dockPositionAfterKey({ x: 0.5, y: 0.5 }, "Enter")).toBeNull();
  });
});

describe("parseDockPosition", () => {
  it("reads a stored position", () => {
    expect(parseDockPosition(JSON.stringify({ x: 0.2, y: 0 }))).toEqual({ x: 0.2, y: 0 });
  });

  it.each([null, "", "not json", "{}", '{"x":2,"y":0}', '{"x":"0","y":0}'])(
    "falls back to the default corner for %j",
    (stored) => {
      expect(parseDockPosition(stored)).toEqual(defaultDockPosition);
    },
  );
});
