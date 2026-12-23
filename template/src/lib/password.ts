import { z } from "zod";
import { texts } from "@/i18n/texts";

// Decisions and input rules of the password pages. The auth server applies its own rules as
// well; these exist to show a clear message before a request is sent.

const minLength = 8;
const maxLength = 128;

const newPassword = z
  .string()
  .min(minLength, { error: () => texts().passwordForm.tooShort(minLength) })
  .max(maxLength, { error: () => texts().passwordForm.tooLong(maxLength) });

const repeated = <T extends { newPassword: string; confirmPassword: string }>(input: T) =>
  input.newPassword === input.confirmPassword;
const repeatedProblem = {
  path: ["confirmPassword"],
  error: () => texts().passwordForm.notRepeated,
};

export const changePasswordSchema = z
  .object({
    currentPassword: z.string().min(1, { error: () => texts().passwordForm.enterCurrent }),
    newPassword,
    confirmPassword: z.string(),
  })
  .refine(repeated, repeatedProblem)
  .refine((input) => input.newPassword !== input.currentPassword, {
    path: ["newPassword"],
    error: () => texts().passwordForm.unchanged,
  });

export const resetPasswordSchema = z
  .object({ newPassword, confirmPassword: z.string() })
  .refine(repeated, repeatedProblem);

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
