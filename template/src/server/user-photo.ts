import { createServerFn } from "@tanstack/react-start";
import { db } from "@/db";
import { readAvatar } from "@/db/profiles";
import { deletedUserSchema } from "@/lib/user-deletion";
import { requireRole } from "@/server/auth";

/** The id of the photo of a user whose account is being deleted, or null. Only for admins. */
export const readUserPhoto = createServerFn({ method: "GET" })
  .validator(deletedUserSchema)
  .handler(async ({ data }): Promise<string | null> => {
    await requireRole("admin");
    return readAvatar(db, data.userId);
  });
