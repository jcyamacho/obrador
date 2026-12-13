import { notFound } from "@tanstack/react-router";
import { createServerFn } from "@tanstack/react-start";
import { db } from "@/db";
import { findProfileDetails, saveProfileDetails } from "@/db/profiles";
import { requireSession } from "@/lib/auth";
import { profileDetailsSchema } from "@/lib/account";

// The user id always comes from the session. The input never names a user, so one user cannot
// read or change the profile of another.

export const getProfileDetails = createServerFn({ method: "GET" }).handler(async () => {
  const { user } = await requireSession();
  const details = await findProfileDetails(db, user.id);

  if (!details) {
    throw notFound();
  }

  return details;
});

export const updateProfileDetails = createServerFn({ method: "POST" })
  .validator(profileDetailsSchema)
  .handler(async ({ data }) => {
    const { user } = await requireSession();
    const saved = await saveProfileDetails(db, user.id, data);

    if (!saved) {
      throw notFound();
    }
  });
