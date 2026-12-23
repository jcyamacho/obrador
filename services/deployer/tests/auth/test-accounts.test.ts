import assert from "node:assert/strict";
import { join } from "node:path";
import { test } from "bun:test";
import { createTestAccounts } from "@/auth/test-accounts.ts";
import { tempDir, TEST_ACCOUNTS } from "../helpers.ts";

test("the accounts are read and reset over the auth server's socket", async () => {
  const socket = join(tempDir(), "auth.sock");
  const requests: string[] = [];
  const server = Bun.serve({
    unix: socket,
    fetch: (request) => {
      requests.push(`${request.method} ${new URL(request.url).pathname}`);
      return Response.json({ accounts: TEST_ACCOUNTS });
    },
  });

  try {
    const accounts = createTestAccounts(socket);
    assert.deepEqual(await accounts.read(), { ok: true, accounts: TEST_ACCOUNTS });
    assert.deepEqual(await accounts.reset(), { ok: true, accounts: TEST_ACCOUNTS });
    assert.deepEqual(requests, ["GET /test-accounts", "POST /test-accounts/reset"]);
  } finally {
    await server.stop(true);
  }
});

test("an auth server that does not answer is a message, not a failure of the panel", async () => {
  const result = await createTestAccounts(join(tempDir(), "missing.sock")).read();
  assert.ok(!result.ok);
  assert.match(result.message, /does not answer/);
});
