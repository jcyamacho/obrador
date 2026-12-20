import type { Context } from "hono";
import { validator } from "hono/validator";
import type { z } from "zod";

/**
 * Checks one part of a request against a schema. A request that does not match gets the
 * answer of `refuse`, which the route chooses because each part fails in its own way.
 */
export function valid<Target extends "form" | "param" | "query", Schema extends z.ZodType>(
  target: Target,
  schema: Schema,
  refuse: (c: Context, error: z.ZodError) => Response,
) {
  return validator(target, (value, c) => {
    const parsed = schema.safeParse(value);
    if (parsed.success) {
      return parsed.data;
    }
    return refuse(c, parsed.error);
  });
}
