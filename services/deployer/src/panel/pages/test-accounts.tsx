import type { JSX } from "hono/jsx/jsx-runtime";
import type { TestAccount, TestAccountsResult } from "@/auth/test-accounts.ts";
import { AdminIcon, BackIcon, UserIcon } from "./icons.tsx";

// The panel's script adds a button to each value. The attribute holds the name of that button.
function AccountCard({ account }: { account: TestAccount }): JSX.Element {
  const admin = account.role === "admin";
  return (
    <section class="part">
      <div class="part-head">
        <h2>
          {admin ? <AdminIcon /> : <UserIcon />}
          {admin ? "Admin" : "User"}
        </h2>
      </div>
      <dl class="credentials">
        <dt>Email</dt>
        <dd data-copy={`Copy the email of the test ${account.role}`}>
          <code>{account.email}</code>
        </dd>
        <dt>Password</dt>
        <dd data-copy={`Copy the password of the test ${account.role}`}>
          <code>{account.password}</code>
        </dd>
      </dl>
    </section>
  );
}

export function testAccountsPage(result: TestAccountsResult): JSX.Element {
  return (
    <>
      <a class="back" href="/_obrador/">
        <BackIcon />
        Overview
      </a>
      <h1>Test accounts of the preview</h1>
      <p class="lead">
        Sign in to your website there with one of these. They work only in the preview, and nothing
        you do with them changes a real user. The agent can use them too.
      </p>
      {result.ok ? (
        <div class="parts">
          {result.accounts.map((account) => (
            <AccountCard account={account} />
          ))}
        </div>
      ) : (
        <p class="empty">{result.message}</p>
      )}
      <p class="lead">
        If one stops working, ask the agent to reset the accounts of the preview. That creates both
        again with new passwords.
      </p>
    </>
  );
}
