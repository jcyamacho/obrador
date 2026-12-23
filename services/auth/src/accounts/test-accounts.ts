import { generateRandomString } from "better-auth/crypto";
import type { Database } from "@/db/client.ts";
import { settings, testAccount, user, verification } from "@/db/schema.ts";
import { insertPassword } from "./password-credential.ts";
import { ADMIN_ROLE, USER_ROLE } from "./roles.ts";

const PASSWORD_LENGTH = 20;

// The ids stay the same after a reset and in every installation, so rows of the development
// database that belong to these users keep their owner. No email can reach a `.test` address.
const IDENTITIES = [
  { id: "test-user", role: USER_ROLE, name: "Test user", email: "user@preview.test" },
  { id: "test-admin", role: ADMIN_ROLE, name: "Test admin", email: "admin@preview.test" },
] as const;

/** An account that exists only in the preview, with the password that it was created with. */
export type TestAccount = { id: string; role: string; email: string; password: string };

export type TestAccountsDeps = {
  /** The database of the preview's accounts, never the one of the website's. */
  previewDb: Database;
  hashPassword: (password: string) => Promise<string>;
  newId: () => string;
};

/** The test accounts, or an empty list before the first start created them. */
export async function readTestAccounts(previewDb: Database): Promise<TestAccount[]> {
  const rows = await previewDb.select().from(testAccount);
  const passwords = new Map(rows.map((row) => [row.userId, row.password]));

  return IDENTITIES.flatMap(({ id, role, email }) => {
    const password = passwords.get(id);
    return password === undefined ? [] : [{ id, role, email, password }];
  });
}

/**
 * Deletes every account, session and setting of the preview, and creates the test accounts with
 * new passwords.
 */
export async function resetTestAccounts(deps: TestAccountsDeps): Promise<TestAccount[]> {
  const created = await Promise.all(
    IDENTITIES.map(async (identity) => {
      const password = generateRandomString(PASSWORD_LENGTH, "a-z", "A-Z", "0-9");
      const passwordHash = await deps.hashPassword(password);
      return { ...identity, password, passwordHash };
    }),
  );

  // The callback must not await: the driver is synchronous and would commit at the first await.
  deps.previewDb.transaction(
    (tx) => {
      // The sessions and the passwords of a user are deleted with the user.
      tx.delete(user).run();
      tx.delete(verification).run();
      tx.delete(settings).run();
      tx.delete(testAccount).run();

      for (const { id, role, name, email, password, passwordHash } of created) {
        tx.insert(user).values({ id, role, name, email, emailVerified: true }).run();
        insertPassword(tx, { userId: id, passwordHash, newId: deps.newId });
        tx.insert(testAccount).values({ userId: id, password }).run();
      }
    },
    { behavior: "immediate" },
  );

  return created.map(({ id, role, email, password }) => ({ id, role, email, password }));
}

/** Creates the test accounts at the first start. Later starts keep them as they are. */
export async function ensureTestAccounts(deps: TestAccountsDeps): Promise<"created" | "kept"> {
  const existing = await readTestAccounts(deps.previewDb);
  if (existing.length > 0) {
    return "kept";
  }
  await resetTestAccounts(deps);
  return "created";
}
