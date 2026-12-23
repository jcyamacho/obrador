import { z } from "zod";
import { errorMessage, moduleLogger } from "@/logging.ts";

const log = moduleLogger("auth");
const TIMEOUT_MS = 5000;

const answer = z.object({
  accounts: z.array(
    z.object({ id: z.string(), role: z.string(), email: z.string(), password: z.string() }),
  ),
});

// An account that exists only in the preview, with its password.
export type TestAccount = z.infer<typeof answer>["accounts"][number];

export type TestAccountsResult =
  { ok: true; accounts: TestAccount[] } | { ok: false; message: string };

export interface TestAccounts {
  read(): Promise<TestAccountsResult>;
  // Deletes every account of the preview and creates the test accounts with new passwords.
  reset(): Promise<TestAccountsResult>;
}

// The auth server owns the accounts of the preview. It answers about them on a socket that only
// the user of the services can open, because every process can connect to its port.
export function createTestAccounts(socket: string): TestAccounts {
  async function ask(method: "GET" | "POST", path: string): Promise<TestAccountsResult> {
    try {
      const response = await fetch(`http://localhost${path}`, {
        unix: socket,
        method,
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      if (!response.ok) throw new Error(`the auth server answered ${response.status}`);

      const body: unknown = await response.json();
      const { accounts } = answer.parse(body);
      return { ok: true, accounts };
    } catch (error) {
      log.warn("The request for the test accounts failed: {message}", {
        message: errorMessage(error),
      });
      return {
        ok: false,
        message: "The auth server does not answer about the test accounts. Try again in a moment.",
      };
    }
  }

  return {
    read: () => ask("GET", "/test-accounts"),
    reset: () => ask("POST", "/test-accounts/reset"),
  };
}
