import { z } from "zod";
import { texts } from "@/i18n/texts";
import { authClient } from "@/lib/auth-client";
import { authErrorMessage } from "@/lib/auth-error";
import type { Role } from "@/lib/session";
import { type UserListSearch, userPageSize } from "@/lib/user-list";

// Admin calls to the auth server. They run in the browser, where the admin's session cookie is
// sent along and the auth server checks the role on every call.

export interface AdminUser {
  id: string;
  name: string;
  email: string;
  role: string;
  /** A blocked user has no session and cannot sign in. */
  blocked: boolean;
}

export interface AdminUserList {
  users: AdminUser[];
  /** How many users match the search, on all pages. */
  total: number;
}

/** One page of the users whose email contains `email`, or of all users, newest first. */
export async function listUsers({ email, page = 1 }: UserListSearch): Promise<AdminUserList> {
  const { data, error } = await authClient.admin.listUsers({
    query: {
      limit: userPageSize,
      offset: (page - 1) * userPageSize,
      sortBy: "createdAt",
      sortDirection: "desc",
      ...(email ? { searchField: "email", searchOperator: "contains", searchValue: email } : {}),
    },
  });

  if (error) {
    throw new Error(authErrorMessage(error, texts().userAdministration.listFailed));
  }

  const users = data.users.map((user) => ({
    id: user.id,
    name: user.name,
    email: user.email,
    role: user.role ?? "user",
    blocked: user.banned === true,
  }));

  return { users, total: data.total };
}

export async function setUserRole(userId: string, role: Role): Promise<void> {
  const { error } = await authClient.admin.setRole({ userId, role });

  if (error) {
    throw new Error(authErrorMessage(error, texts().userAdministration.roleFailed));
  }
}

/** Ends the user's sessions and keeps the user from signing in. */
export async function blockUser(userId: string): Promise<void> {
  const { error } = await authClient.admin.banUser({ userId });

  if (error) {
    throw new Error(authErrorMessage(error, texts().userAdministration.blockFailed));
  }
}

export async function unblockUser(userId: string): Promise<void> {
  const { error } = await authClient.admin.unbanUser({ userId });

  if (error) {
    throw new Error(authErrorMessage(error, texts().userAdministration.unblockFailed));
  }
}

/** Deletes only the account. `deleteUser` in `user-deletion.ts` also deletes the app's data. */
export async function deleteAccount(userId: string): Promise<void> {
  const { error } = await authClient.admin.removeUser({ userId });

  if (error) {
    throw new Error(authErrorMessage(error, texts().userAdministration.accountFailed));
  }
}

const temporaryPasswordSchema = z.object({ temporaryPassword: z.string().min(1) });

/**
 * Has the auth server replace the user's password with a random one and end the user's sessions.
 * The user must change that password at the next sign-in. The answer is the only place where the
 * password can be read, so show it to the admin and do not store or log it.
 */
export async function resetPassword(userId: string): Promise<string> {
  const url = `/_auth/users/${encodeURIComponent(userId)}/temporary-password`;
  const response = await fetch(url, { method: "POST" });

  if (!response.ok) {
    const { status } = response;
    // This route answers without a code. A 404 means that the user no longer exists.
    const code = status === 404 ? "USER_NOT_FOUND" : undefined;
    const fallback = texts().userAdministration.resetFailed(status);
    throw new Error(authErrorMessage({ code, status }, fallback));
  }

  const body = temporaryPasswordSchema.parse(await response.json());
  return body.temporaryPassword;
}

export async function setSignupEnabled(signupEnabled: boolean): Promise<void> {
  const response = await fetch("/_auth/settings", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ signupEnabled }),
  });

  if (!response.ok) {
    const fallback = texts().userAdministration.settingsFailed(response.status);
    throw new Error(authErrorMessage(response, fallback));
  }
}
