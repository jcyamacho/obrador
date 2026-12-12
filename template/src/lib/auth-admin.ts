import { authClient } from "@/lib/auth-client";
import type { Role } from "@/lib/session";

// Admin calls to the auth server. They run in the browser, where the admin's session cookie is
// sent along and the auth server checks the role on every call.

const userPageSize = 100;

export interface AdminUser {
  id: string;
  name: string;
  email: string;
  role: string;
}

export interface AdminUserList {
  users: AdminUser[];
  total: number;
}

export async function listUsers(): Promise<AdminUserList> {
  const { data, error } = await authClient.admin.listUsers({
    query: { limit: userPageSize, sortBy: "createdAt", sortDirection: "desc" },
  });

  if (error) {
    throw new Error(error.message ?? "The auth server could not list the users.");
  }

  const users = data.users.map((user) => ({
    id: user.id,
    name: user.name,
    email: user.email,
    role: user.role ?? "user",
  }));

  return { users, total: data.total };
}

export async function setUserRole(userId: string, role: Role): Promise<void> {
  const { error } = await authClient.admin.setRole({ userId, role });

  if (error) {
    throw new Error(error.message ?? "The auth server could not change the role.");
  }
}

export async function setSignupEnabled(signupEnabled: boolean): Promise<void> {
  const response = await fetch("/_auth/settings", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ signupEnabled }),
  });

  if (!response.ok) {
    throw new Error(`The auth server answered ${response.status} to the settings change.`);
  }
}
