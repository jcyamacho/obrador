import { generateRandomString } from "better-auth/crypto";
import { eq } from "drizzle-orm";
import type { Database } from "@/db/client.ts";
import { user } from "@/db/schema.ts";
import { imposePassword } from "./password-credential.ts";

const TEMPORARY_PASSWORD_LENGTH = 16;

export type TemporaryPasswordDeps = {
  db: Database;
  hashPassword: (password: string) => Promise<string>;
  newId: () => string;
};

/**
 * Replaces the user's password with a random one, which the user must change at the next
 * sign-in, and ends the user's sessions. Returns the password, which is stored only as a
 * hash and must not be logged, or null when the user does not exist.
 */
export async function setTemporaryPassword(
  deps: TemporaryPasswordDeps,
  userId: string,
): Promise<string | null> {
  const password = generateRandomString(TEMPORARY_PASSWORD_LENGTH, "a-z", "A-Z", "0-9");
  const passwordHash = await deps.hashPassword(password);

  // The callback must not await: the driver is synchronous and would commit at the first await.
  const userExists = deps.db.transaction(
    (tx) => {
      const found = tx.select({ id: user.id }).from(user).where(eq(user.id, userId)).get();
      if (found === undefined) {
        return false;
      }
      imposePassword(tx, { userId, passwordHash, newId: deps.newId });
      return true;
    },
    { behavior: "immediate" },
  );

  return userExists ? password : null;
}
