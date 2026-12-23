import { Hono } from "hono";
import type { TestAccount } from "@/accounts/test-accounts.ts";

export type TestAccountsApiDeps = {
  read: () => Promise<TestAccount[]>;
  reset: () => Promise<TestAccount[]>;
};

/**
 * What the deployer asks about the preview's accounts. The answers hold passwords, so this is
 * served on a Unix socket that only the services can open, never on the server's port.
 */
export function createTestAccountsApi(deps: TestAccountsApiDeps): Hono {
  const app = new Hono();

  app.get("/test-accounts", async (c) => {
    const accounts = await deps.read();
    return c.json({ accounts });
  });

  app.post("/test-accounts/reset", async (c) => {
    const accounts = await deps.reset();
    return c.json({ accounts });
  });

  return app;
}
