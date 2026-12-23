import { generateId } from "better-auth";
import { hashPassword } from "better-auth/crypto";
import { type AuthDeps, createAuthGateway } from "./accounts/better-auth.ts";
import { setTemporaryPassword } from "./accounts/temporary-password.ts";
import type { Accounts } from "./app.ts";
import { createSettingsStore, type Settings } from "./settings.ts";

export const newId = () => generateId();

export type AccountsOptions = Omit<AuthDeps, "isSignupEnabled"> & {
  /** The settings that hold until an admin of these accounts changes them. */
  defaults: Settings;
};

/** The accounts stored in `options.db`, with every operation on them bound to that database. */
export function createAccounts(options: AccountsOptions): Accounts {
  const { defaults, ...identity } = options;
  const { db } = identity;
  const settings = createSettingsStore(db, defaults);
  const isSignupEnabled = async () => {
    const current = await settings.get();
    return current.signupEnabled;
  };

  return {
    settings,
    auth: createAuthGateway({ ...identity, isSignupEnabled }),
    setTemporaryPassword: (userId) => setTemporaryPassword({ db, hashPassword, newId }, userId),
  };
}
