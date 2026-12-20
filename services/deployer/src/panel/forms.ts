import { validator } from "hono/validator";
import { z } from "zod";
import { releaseIdSchema } from "@/release-id.ts";
import { firstProblem } from "@/validation.ts";
import type { PanelContext } from "./context.ts";
import type { Notice } from "./layout.tsx";

const environment = z.enum(["prod", "dev"], {
  error: "Choose the production or the development environment.",
});

export const releaseForm = z.object({ release: releaseIdSchema });

// The deployer checks the name and the value of a variable itself, and answers with what is
// wrong with them.
export const setVariableForm = z.object({
  env: environment,
  name: z.string().trim().default(""),
  // Browsers send CRLF line breaks in form fields.
  value: z
    .string()
    .default("")
    .transform((text) => text.replaceAll("\r\n", "\n")),
});

export const deleteVariableForm = z.object({ env: environment, name: z.string().default("") });

export const restoreForm = z.object({
  confirm: z.literal("yes", { error: "Tick the confirmation box to restore." }),
  name: z.string().default(""),
});

// Switching to `auto` removes the review step, so that form must also carry a confirmation.
export const deployModeForm = z.discriminatedUnion(
  "mode",
  [
    z.object({ mode: z.literal("approve") }),
    z.object({
      mode: z.literal("auto"),
      confirm: z.literal("yes", {
        error: "Confirm the switch to automatic publishing with the control at the top.",
      }),
    }),
  ],
  { error: "Choose automatic publishing or approval." },
);

// The address of the logs page can be typed or kept from an earlier visit, so a kind or a
// release that is not valid falls back to the default instead of failing.
export const logsQuery = z.object({
  kind: z.enum(["deploy", "release", "preview"]).catch("deploy"),
  release: releaseIdSchema.optional().catch(undefined),
});

type Refusal = (c: PanelContext, notice: Notice) => Promise<Response>;

// Checks the fields of a posted form. A form that fails is answered by `refuse`, with the first
// problem as the notice.
export function form<Schema extends z.ZodType>(schema: Schema, refuse: Refusal) {
  return validator("form", (value, c: PanelContext) => {
    const parsed = schema.safeParse(value);
    if (parsed.success) return parsed.data;
    return refuse(c, { kind: "error", message: firstProblem(parsed.error) });
  });
}
