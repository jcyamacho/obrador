import { z } from "zod";

// Input schemas for the notes feature. The form uses them to show field errors and the server
// functions use them to validate, so both sides agree on what a valid note is.
export const noteInputSchema = z.object({
  title: z
    .string()
    .trim()
    .min(1, "Give the note a title.")
    .max(120, "Keep the title under 120 characters."),
  body: z.string().trim().max(5000, "Keep the note under 5,000 characters."),
});

export const noteIdSchema = z.object({ id: z.uuid() });

export const noteUpdateSchema = noteInputSchema.extend(noteIdSchema.shape);

export const notePinSchema = noteIdSchema.extend({ pinned: z.boolean() });

export type NoteInput = z.infer<typeof noteInputSchema>;
