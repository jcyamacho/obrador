import assert from "node:assert/strict";
import { test } from "bun:test";
import type { TestAccount } from "@/accounts/test-accounts.ts";
import { createTestAccountsApi } from "@/preview/test-accounts.ts";

const account = (password: string): TestAccount => ({
  id: "test-user",
  role: "user",
  email: "user@preview.test",
  password,
});

test("the accounts are read with GET and replaced only with POST", async () => {
  let current = [account("first-password")];
  const api = createTestAccountsApi({
    read: async () => current,
    reset: async () => {
      current = [account("second-password")];
      return current;
    },
  });
  const read = async () => (await api.request("/test-accounts")).json();

  assert.deepEqual(await read(), { accounts: [account("first-password")] });
  assert.equal((await api.request("/test-accounts/reset")).status, 404);
  assert.deepEqual(await read(), { accounts: [account("first-password")] });

  const reset = await api.request("/test-accounts/reset", { method: "POST" });
  assert.deepEqual(await reset.json(), { accounts: [account("second-password")] });
});
