import { eq, like } from "drizzle-orm";
import type { Database } from "@/db/client.ts";
import { user } from "@/db/schema.ts";
import { imposePassword, insertPassword } from "./password-credential.ts";
import { ADMIN_ROLE, hasRole } from "./roles.ts";

export type BootstrapAction =
  { kind: "none" } | { kind: "create" } | { kind: "promote"; userId: string };

/**
 * Decides what the startup bootstrap does. An installation with no admin left
 * (for example after the last one demoted itself) cannot reach the agent, so
 * the account named by ADMIN_EMAIL is restored from the environment. `roles`
 * are those of the users who can sign in: a blocked admin is no way in.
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

/** True while a block set through the Admin plugin keeps the user from signing in. */
export function isBlocked(
  state: { banned: boolean | null; banExpires: Date | null },
  now: Date,
): boolean {
  return state.banned === true && (state.banExpires === null || state.banExpires > now);
}

export type BootstrapDeps = {
  db: Database;
  admin: { email: string; password: string };
  hashPassword: (password: string) => Promise<string>;
  newId: () => string;
};

/**
 * Creates the first admin, or restores admin access to the ADMIN_EMAIL account,
 * only when no admin can sign in. Either way the account must change its password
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
        .select({ role: user.role, banned: user.banned, banExpires: user.banExpires })
        .from(user)
        .where(like(user.role, `%${ADMIN_ROLE}%`))
        .all();
      const existing = tx
        .select({ id: user.id })
        .from(user)
        .where(eq(user.email, admin.email))
        .all();

      const now = new Date();
      const usable = candidates.filter((row) => !isBlocked(row, now));
      const action = decideBootstrap({
        roles: usable.map((row) => row.role),
        userIdWithAdminEmail: existing[0]?.id ?? null,
      });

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
        insertPassword(tx, { userId, passwordHash, newId: deps.newId });
      }

      if (action.kind === "promote") {
        const { userId } = action;
        tx.update(user)
          .set({
            role: ADMIN_ROLE,
            emailVerified: true,
            banned: false,
            banReason: null,
            banExpires: null,
          })
          .where(eq(user.id, userId))
          .run();
        imposePassword(tx, { userId, passwordHash, newId: deps.newId });
      }

      return action;
    },
    { behavior: "immediate" },
  );
}
