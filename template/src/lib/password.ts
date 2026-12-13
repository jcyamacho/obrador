import { z } from "zod";

// Decisions and input rules of the password pages. The auth server applies its own rules as
// well; these exist to show a clear message before a request is sent.

const newPassword = z
  .string()
  .min(8, "Use at least 8 characters.")
  .max(128, "Use at most 128 characters.");

const repeated = <T extends { newPassword: string; confirmPassword: string }>(input: T) =>
  input.newPassword === input.confirmPassword;
const repeatedMessage = { path: ["confirmPassword"], message: "The two passwords do not match." };

export const changePasswordSchema = z
  .object({
    currentPassword: z.string().min(1, "Enter your current password."),
    newPassword,
    confirmPassword: z.string(),
  })
  .refine(repeated, repeatedMessage)
  .refine((input) => input.newPassword !== input.currentPassword, {
    path: ["newPassword"],
    message: "Choose a password different from the current one.",
  });

export const resetPasswordSchema = z
  .object({ newPassword, confirmPassword: z.string() })
  .refine(repeated, repeatedMessage);

export type PasswordFieldErrors = Partial<
  Record<"currentPassword" | "newPassword" | "confirmPassword", string[]>
>;

export type ResetLink = { state: "usable"; token: string } | { state: "expired" };

/**
 * Reads the query of the page a reset email links to. The auth server sends the user there
 * with `token` when the link is good and with `error` when it expired or was already used.
 */
export function readResetLink(search: { token?: string; error?: string }): ResetLink {
  if (search.error || !search.token) {
    return { state: "expired" };
  }

  return { state: "usable", token: search.token };
}

/** True when the auth server refused a reset because its token is no longer valid. */
export function isExpiredTokenError(error: { code?: string } | null): boolean {
  return error?.code === "INVALID_TOKEN";
}
