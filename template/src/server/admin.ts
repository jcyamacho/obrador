import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { db } from "@/db";
import { deleteProfile, readAvatar } from "@/db/profiles";
import { env } from "@/env";
import { hasRole } from "@/lib/session";
import { getSession, requireRole } from "@/server/auth";
import { callerHeaders } from "@/server/caller-headers.server";

/** The parts of the installation that an admin opens from the website. */
export interface AdminLinks {
  /**
   * A page of the panel that opens the agent and links this browser to it when it is not linked
   * yet. The agent's own address would ask such a browser for a token.
   */
  agent: string;
  /** `null` when the installation has no preview. It has no slash at the end. */
  preview: string | null;
  panel: string;
}

/**
 * The addresses for the admin dock, or `null` when the visitor is not an admin. They are
 * protocol-relative, so they keep the scheme of the page that shows them.
 *
 * Every page asks for them, so a failed session lookup hides the dock and does not break the page.
 */
export const getAdminLinks = createServerFn({ method: "GET" }).handler(
  async (): Promise<AdminLinks | null> => {
    // A visitor without cookies has no session, so most page views need no lookup.
    if (!callerHeaders().has("cookie")) {
      return null;
    }

    try {
      const session = await getSession();

      if (session === null || !hasRole(session.user, "admin")) {
        return null;
      }
    } catch (error) {
      console.error("The admin links are hidden because the session lookup failed.", error);
      return null;
    }

    return {
      agent: `//${env.AGENT_HOST}/_obrador/agent`,
      preview: env.PREVIEW_HOST === undefined ? null : `//${env.PREVIEW_HOST}`,
      panel: `//${env.AGENT_HOST}/_obrador/`,
    };
  },
);

const deletedUserSchema = z.object({ userId: z.string().min(1) });

/** The id of the photo of a user whose account is being deleted, or null. Only for admins. */
export const readUserPhoto = createServerFn({ method: "GET" })
  .validator(deletedUserSchema)
  .handler(async ({ data }): Promise<string | null> => {
    await requireRole("admin");
    return readAvatar(db, data.userId);
  });

/**
 * Deletes what the app stores about a user whose account is being deleted. The account itself
 * belongs to the auth server. Unlike the functions for a user's own data, this one takes a user
 * id, so it is only for admins.
 */
export const deleteUserData = createServerFn({ method: "POST" })
  .validator(deletedUserSchema)
  .handler(async ({ data }): Promise<void> => {
    const { user } = await requireRole("admin");

    if (data.userId === user.id) {
      throw new Error("You cannot delete your own account here.");
    }

    try {
      await deleteProfile(db, data.userId);
    } catch (error) {
      // The admin's page only says that the deletion failed. The cause, such as a table that still
      // references the profile, is for whoever reads the app's log.
      console.error("The data of a user could not be deleted.", error);
      throw error;
    }
  });
