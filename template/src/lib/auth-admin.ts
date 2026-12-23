import { z } from "zod";
import { authClient } from "@/lib/auth-client";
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
    throw new Error(error.message ?? "The auth server could not list the users.");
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
    throw new Error(error.message ?? "The auth server could not change the role.");
  }
}

/** Ends the user's sessions and keeps the user from signing in. */
export async function blockUser(userId: string): Promise<void> {
  const { error } = await authClient.admin.banUser({ userId });

  if (error) {
    throw new Error(error.message ?? "The auth server could not block the user.");
  }
}

export async function unblockUser(userId: string): Promise<void> {
  const { error } = await authClient.admin.unbanUser({ userId });

  if (error) {
    throw new Error(error.message ?? "The auth server could not unblock the user.");
  }
}

/** Deletes only the account. `deleteUser` in `user-deletion.ts` also deletes the app's data. */
export async function deleteAccount(userId: string): Promise<void> {
  const { error } = await authClient.admin.removeUser({ userId });

  if (error) {
    throw new Error(error.message ?? "The auth server could not delete the account.");
  }
}

const refusalSchema = z.object({ message: z.string().min(1) });

/** The reason that the auth server gives for a refusal, or `fallback` when it gives none. */
async function refusalReason(response: Response, fallback: string): Promise<string> {
  const body = refusalSchema.safeParse(await response.json().catch(() => null));
  return body.success ? body.data.message : fallback;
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
    const fallback = `The auth server answered ${response.status} to the password reset.`;
    throw new Error(await refusalReason(response, fallback));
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
    const fallback = `The auth server answered ${response.status} to the settings change.`;
    throw new Error(await refusalReason(response, fallback));
  }
}
