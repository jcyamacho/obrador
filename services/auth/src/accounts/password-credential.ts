import { and, eq } from "drizzle-orm";
import type { Database } from "@/db/client.ts";
import { account, session, user } from "@/db/schema.ts";

const CREDENTIAL_PROVIDER = "credential";

export type Transaction = Parameters<Parameters<Database["transaction"]>[0]>[0];

export type PasswordCredential = {
  userId: string;
  passwordHash: string;
  newId: () => string;
};

export function insertPassword(tx: Transaction, credential: PasswordCredential): void {
  const { userId, passwordHash, newId } = credential;
  tx.insert(account)
    .values({
      id: newId(),
      accountId: userId,
      providerId: CREDENTIAL_PROVIDER,
      userId,
      password: passwordHash,
    })
    .run();
}

/**
 * Gives the user a password that someone else chose: the user must change it at the next
 * sign-in, and every open session ends. A user who had no password gets one.
 */
export function imposePassword(tx: Transaction, credential: PasswordCredential): void {
  const { userId, passwordHash } = credential;
  const updated = tx
    .update(account)
    .set({ password: passwordHash })
    .where(and(eq(account.userId, userId), eq(account.providerId, CREDENTIAL_PROVIDER)))
    .returning({ id: account.id })
    .all();
  if (updated.length === 0) {
    insertPassword(tx, credential);
  }

  tx.update(user).set({ mustChangePassword: true }).where(eq(user.id, userId)).run();
  tx.delete(session).where(eq(session.userId, userId)).run();
}
