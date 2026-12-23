import { messageFor } from "@/i18n/message-for";
import { texts } from "@/i18n/texts";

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
  const { byCode, byStatus } = texts().authError;
  return messageFor(byCode, code) ?? messageFor(byStatus, status) ?? fallback;
}
