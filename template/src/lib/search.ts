import { z } from "zod";

/**
 * An optional search parameter of a page. Anyone can write any URL, so a value that `schema` does
 * not accept counts as missing. Without this, the router answers the whole page with an error.
 */
export function searchParam<T extends z.ZodType>(schema: T) {
  return schema.optional().catch(undefined);
}
