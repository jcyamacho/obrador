import { z } from "zod";
import type { Cursor } from "@/storage/image-index.ts";

export const DEFAULT_PAGE_SIZE = 50;
export const MAX_PAGE_SIZE = 100;

const CURSOR_PATTERN = /^(\d{1,15})\.([A-Za-z0-9_-]{22})$/;

export function encodeCursor(cursor: Cursor): string {
  return `${cursor.created}.${cursor.id}`;
}

const cursorSchema = z
  .string()
  .regex(CURSOR_PATTERN)
  .transform((value): Cursor => {
    const [created, id] = value.split(".");
    return { created: Number(created), id: String(id) };
  });

/** The `limit`, `cursor` and `all` of a listing's query. */
export const pageQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(MAX_PAGE_SIZE).default(DEFAULT_PAGE_SIZE),
  cursor: cursorSchema.nullable().default(null),
  all: z
    .string()
    .optional()
    .transform((value) => value === "1"),
});
