import { z } from "zod";
import { texts } from "@/i18n/texts";
import { imageIdSchema } from "@/lib/media";

// Input schema for an avatar change. It names only the image, and Zod drops every other key, so
// a request cannot choose the row it changes or set another column.
export const avatarSchema = z.object({ imageId: imageIdSchema.nullable() });

const nameMaxLength = 80;

export const displayNameSchema = z
  .string()
  .trim()
  .min(1, { error: () => texts().nameForm.enterName })
  .max(nameMaxLength, { error: () => texts().nameForm.tooLong(nameMaxLength) });
