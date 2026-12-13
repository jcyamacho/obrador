import { z } from "zod";

export const bioMaxLength = 500;

const emptyToNull = (value: string) => (value === "" ? null : value);

// Input schema for the fields of a profile that the app owns. The form uses it to show field
// errors and the server function uses it to validate. It names only those fields, and Zod drops
// every other key, so a request cannot choose the row it changes or set a column not listed here.
export const profileDetailsSchema = z.object({
  bio: z
    .string()
    .trim()
    .max(bioMaxLength, `Keep the bio under ${bioMaxLength} characters.`)
    .transform(emptyToNull),
  phone: z
    .string()
    .trim()
    .regex(
      /^(\+?[0-9(][0-9 ()-]{5,18}[0-9])?$/,
      "Use digits, spaces, brackets or dashes, with an optional leading +.",
    )
    .transform(emptyToNull),
});

/** What a form sends: plain text, where an empty field means "no value". */
export type ProfileDetailsInput = z.input<typeof profileDetailsSchema>;

/** What the database holds after validation: trimmed text, or null for an empty field. */
export type ProfileDetails = z.output<typeof profileDetailsSchema>;

export const displayNameSchema = z
  .string()
  .trim()
  .min(1, "Enter your name.")
  .max(80, "Keep the name under 80 characters.");
