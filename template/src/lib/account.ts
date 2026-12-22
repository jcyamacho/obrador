import { z } from "zod";
import { imageIdSchema } from "@/lib/media";

// Input schema for an avatar change. It names only the image, and Zod drops every other key, so
// a request cannot choose the row it changes or set another column.
export const avatarSchema = z.object({ imageId: imageIdSchema.nullable() });

export const displayNameSchema = z
  .string()
  .trim()
  .min(1, "Enter your name.")
  .max(80, "Keep the name under 80 characters.");
