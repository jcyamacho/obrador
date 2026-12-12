export const ADMIN_ROLE = "admin";
export const USER_ROLE = "user";

/** The Admin plugin stores several roles as a comma-separated list. */
export function hasRole(roles: string | null | undefined, wanted: string): boolean {
  if (!roles) {
    return false;
  }
  return roles
    .split(",")
    .map((role) => role.trim())
    .includes(wanted);
}
