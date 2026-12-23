import { and, eq, gt } from "drizzle-orm";
import type { Database } from "@/db/client.ts";
import { session, user } from "@/db/schema.ts";
import type { SessionUser } from "./better-auth.ts";

/**
 * The user of the session with this id, or null when the session has expired or was ended, for
 * example by a sign-out or because an admin blocked the user. The id is not the session's token,
 * so it does not let anyone act as the user.
 */
export async function findSessionUser(
  db: Database,
  sessionId: string,
): Promise<SessionUser | null> {
  const rows = await db
    .select({
      id: user.id,
      email: user.email,
      role: user.role,
      mustChangePassword: user.mustChangePassword,
    })
    .from(session)
    .innerJoin(user, eq(session.userId, user.id))
    .where(and(eq(session.id, sessionId), gt(session.expiresAt, new Date())))
    .limit(1);

  const found = rows[0];
  if (found === undefined) {
    return null;
  }
  return { ...found, mustChangePassword: found.mustChangePassword === true };
}
