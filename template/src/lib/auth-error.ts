/** A refusal of the auth server, as its client and its own routes give it. */
interface AuthRefusal {
  code?: string;
  status?: number;
}

/**
 * The text to show for a refusal of the auth server. The server's own `message` is always in
 * English, so this chooses a text of the website by the code, or by the status of an answer
 * without a known code. `fallback` says what did not happen, for every other refusal.
 */
export function authErrorMessage({ code, status }: AuthRefusal, fallback: string): string {
  return messageForCode(code) ?? messageForStatus(status) ?? fallback;
}

function messageForCode(code: string | undefined): string | null {
  switch (code) {
    case "INVALID_EMAIL_OR_PASSWORD":
      return "The email or the password is not correct.";
    case "INVALID_EMAIL":
      return "Enter a valid email address.";
    case "INVALID_PASSWORD":
      return "The current password is not correct.";
    case "PASSWORD_UNCHANGED":
      return "Choose a password different from the current one.";
    case "PASSWORD_TOO_SHORT":
      return "The password is too short.";
    case "PASSWORD_TOO_LONG":
      return "The password is too long.";
    case "USER_ALREADY_EXISTS":
    case "USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL":
      return "An account with this email already exists. Sign in or use another email.";
    case "EMAIL_NOT_VERIFIED":
      return "Verify your email address first. Open the link in the email we sent you.";
    case "SIGNUP_DISABLED":
      return "Sign-up is closed.";
    case "BANNED_USER":
      return "This account is blocked. Contact an administrator of this site.";
    case "USER_NOT_FOUND":
      return "This user does not exist.";
    default:
      return null;
  }
}

function messageForStatus(status: number | undefined): string | null {
  switch (status) {
    case 401:
      return "Your session has ended. Sign in again.";
    case 403:
      return "You are not allowed to do this.";
    case 429:
      return "Too many attempts. Wait a moment and try again.";
    default:
      return null;
  }
}
