export const DEFAULT_PAGE_SIZE = 50;
export const MAX_PAGE_SIZE = 100;

/** Position after which the next page starts, in the newest-first order. */
export type Cursor = { created: number; id: string };

const CURSOR_PATTERN = /^(\d{1,15})\.([A-Za-z0-9_-]{22})$/;

export function encodeCursor(cursor: Cursor): string {
  return `${cursor.created}.${cursor.id}`;
}

export type PageRequest = { limit: number; cursor: Cursor | null; all: boolean };

/** Reads `limit`, `cursor` and `all` from the query, or null when one is malformed. */
export function parsePageRequest(params: URLSearchParams): PageRequest | null {
  const rawLimit = params.get("limit");
  const limit = rawLimit === null ? DEFAULT_PAGE_SIZE : Number(rawLimit);
  if (!Number.isInteger(limit) || limit < 1 || limit > MAX_PAGE_SIZE) {
    return null;
  }

  const rawCursor = params.get("cursor");
  const match = rawCursor === null ? null : CURSOR_PATTERN.exec(rawCursor);
  if (rawCursor !== null && match === null) {
    return null;
  }
  const cursor = match === null ? null : { created: Number(match[1]), id: String(match[2]) };

  return { limit, cursor, all: params.get("all") === "1" };
}
