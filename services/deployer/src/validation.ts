import type { z } from "zod";

// What a schema found wrong with a request, as one message for the person or program that
// sent it.
export function firstProblem(error: z.ZodError): string {
  return error.issues[0]?.message ?? "The request is not valid.";
}
