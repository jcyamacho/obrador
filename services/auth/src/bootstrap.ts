import { and, eq, like } from "drizzle-orm";
import type { Database } from "./db/client.ts";
import { account, session, user } from "./db/schema.ts";
import { ADMIN_ROLE, hasRole } from "./roles.ts";

const CREDENTIAL_PROVIDER = "credential";

export type BootstrapAction =
  { kind: "none" } | { kind: "create" } | { kind: "promote"; userId: string };

/**
 * Decides what the startup bootstrap does. An installation with no admin left
 * (for example after the last one demoted itself) cannot reach the agent, so
 * the account named by ADMIN_EMAIL is restored from the environment.
 */
export function decideBootstrap(state: {
  roles: readonly (string | null)[];
  userIdWithAdminEmail: string | null;
}): BootstrapAction {
  const adminExists = state.roles.some((role) => hasRole(role, ADMIN_ROLE));
  if (adminExists) {
    return { kind: "none" };
  }
  if (state.userIdWithAdminEmail !== null) {
    return { kind: "promote", userId: state.userIdWithAdminEmail };
  }
  return { kind: "create" };
}

export type BootstrapDeps = {
  db: Database;
  admin: { email: string; password: string };
  hashPassword: (password: string) => Promise<string>;
  newId: () => string;
};

/**
 * Creates the first admin, or restores admin access to the ADMIN_EMAIL account,
 * only when no admin exists. Either way the account must change its password
 * at the next sign-in.
 */
export async function bootstrapAdmin(deps: BootstrapDeps): Promise<BootstrapAction> {
  const { db, admin } = deps;
  const passwordHash = await deps.hashPassword(admin.password);

  // The driver is synchronous: the callback must not await, or the statements
  // after the first await would run after the commit.
  // "immediate" takes the write lock before the first read. A deferred
  // transaction that reads and then writes fails at once, without the busy
  // timeout, when another process wrote in between.
  return db.transaction(
    (tx) => {
      const candidates = tx
        .select({ role: user.role })
        .from(user)
        .where(like(user.role, `%${ADMIN_ROLE}%`))
        .all();
      const existing = tx
        .select({ id: user.id })
        .from(user)
        .where(eq(user.email, admin.email))
        .all();

      const action = decideBootstrap({
        roles: candidates.map((row) => row.role),
        userIdWithAdminEmail: existing[0]?.id ?? null,
      });

      const insertCredential = (userId: string) =>
        tx
          .insert(account)
          .values({
            id: deps.newId(),
            accountId: userId,
            providerId: CREDENTIAL_PROVIDER,
            userId,
            password: passwordHash,
          })
          .run();

      if (action.kind === "create") {
        const userId = deps.newId();
        tx.insert(user)
          .values({
            id: userId,
            name: "Admin",
            email: admin.email,
            emailVerified: true,
            role: ADMIN_ROLE,
            mustChangePassword: true,
          })
          .run();
        insertCredential(userId);
      }

      if (action.kind === "promote") {
        const { userId } = action;
        tx.update(user)
          .set({
            role: ADMIN_ROLE,
            emailVerified: true,
            mustChangePassword: true,
            banned: false,
            banReason: null,
            banExpires: null,
          })
          .where(eq(user.id, userId))
          .run();

        const credential = and(
          eq(account.userId, userId),
          eq(account.providerId, CREDENTIAL_PROVIDER),
        );
        const updated = tx
          .update(account)
          .set({ password: passwordHash })
          .where(credential)
          .returning({ id: account.id })
          .all();
        if (updated.length === 0) {
          insertCredential(userId);
        }

        tx.delete(session).where(eq(session.userId, userId)).run();
      }

      return action;
    },
    { behavior: "immediate" },
  );
}
