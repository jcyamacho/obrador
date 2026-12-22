import { z } from "zod";

const share = z.number().min(0).max(1);
const positionSchema = z.object({ x: share, y: share });

/**
 * Where the admin dock is, as a share of the free space around it: 0 is the left or top edge and 1
 * is the right or bottom edge. A share keeps the dock inside the window at every window size.
 */
export type DockPosition = z.infer<typeof positionSchema>;

export const defaultDockPosition: DockPosition = { x: 1, y: 1 };

interface Point {
  x: number;
  y: number;
}

interface Size {
  width: number;
  height: number;
}

const keyStep = 0.05;

const keyMoves = new Map<string, Point>([
  ["ArrowLeft", { x: -keyStep, y: 0 }],
  ["ArrowRight", { x: keyStep, y: 0 }],
  ["ArrowUp", { x: 0, y: -keyStep }],
  ["ArrowDown", { x: 0, y: keyStep }],
]);

function clampShare(value: number): number {
  return Math.min(1, Math.max(0, value));
}

function shareOf(offset: number, free: number): number {
  return free > 0 ? clampShare(offset / free) : 0;
}

/** The position that puts the dock's top left corner at `corner`, measured inside `area`. */
export function dockPositionAt(corner: Point, dock: Size, area: Size): DockPosition {
  return {
    x: shareOf(corner.x, area.width - dock.width),
    y: shareOf(corner.y, area.height - dock.height),
  };
}

/** The position after an arrow key, or `null` for a key that does not move the dock. */
export function dockPositionAfterKey(position: DockPosition, key: string): DockPosition | null {
  const move = keyMoves.get(key);

  if (!move) {
    return null;
  }

  return { x: clampShare(position.x + move.x), y: clampShare(position.y + move.y) };
}

/** Reads a stored position. Anything else than a valid one gives the default corner. */
export function parseDockPosition(stored: string | null): DockPosition {
  if (stored === null) {
    return defaultDockPosition;
  }

  try {
    return positionSchema.parse(JSON.parse(stored));
  } catch {
    return defaultDockPosition;
  }
}
