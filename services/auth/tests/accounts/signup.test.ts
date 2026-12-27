import assert from "node:assert/strict";
import { afterAll, beforeEach, test } from "bun:test";
import { createAuthGateway } from "@/accounts/better-auth.ts";
import type { MailMessage } from "@/accounts/mail.ts";
import * as schema from "@/db/schema.ts";
import { parseEnv } from "@/env.ts";
import { openTestDatabase } from "../test-database.ts";

// Email sign-up with SMTP configured, when Better Auth answers a known address and a new one alike:
// the real instances on a real SQLite file, with a mailer that keeps the messages.
const env = parseEnv({
  AUTH_DATABASE_URL: "file:/data/db/auth/auth.db",
  AUTH_SECRET: "k9!vQ2#xL7@mZ4$wN8^bT1&cR5*dY3(e",
  APP_HOST: "app.localhost",
  AGENT_HOST: "agent.localhost",
  ADMIN_EMAIL: "admin@example.com",
  ADMIN_PASSWORD: "initial-password",
});

const database = await openTestDatabase();
const sent: MailMessage[] = [];
let signupEnabled = true;
const auth = createAuthGateway({
  scope: "website",
  hosts: env.hosts,
  secret: env.secret,
  env,
  db: database.db,
  mailer: {
    send: async (message) => {
      sent.push(message);
    },
  },
  isSignupEnabled: async () => signupEnabled,
});

afterAll(() => database.close());

beforeEach(async () => {
  sent.length = 0;
  signupEnabled = true;
  await database.db.delete(schema.user);
});

let clientAddress = 0;

function signUp(email: string): Promise<Response> {
  clientAddress += 1;
  const host = "app.localhost:8080";
  const request = new Request(`http://${host}/_auth/api/sign-up/email`, {
    method: "POST",
    headers: {
      host,
      "x-forwarded-host": host,
      "x-forwarded-proto": "http",
      "x-forwarded-for": `198.51.100.${clientAddress}`,
      origin: `http://${host}`,
      "content-type": "application/json",
    },
    body: JSON.stringify({ name: "Ada", email, password: "ada-password-1" }),
  });
  return auth.handle(request, { proto: "http", host, origin: `http://${host}` });
}

test("while sign-up is closed, a new and a known address are refused and get no email", async () => {
  await signUp("ada@example.com");
  sent.length = 0;
  signupEnabled = false;

  for (const email of ["ada@example.com", "new@example.com"]) {
    const response = await signUp(email);
    assert.equal(response.status, 403, email);
    assert.equal((await response.json()).code, "SIGNUP_DISABLED");
  }
  assert.deepEqual(sent, []);
  assert.equal((await database.db.select().from(schema.user)).length, 1);
});

test("a sign-up with a known address answers as a new one, and the email tells the owner", async () => {
  const created = await signUp("ada@example.com");
  const repeated = await signUp("Ada@Example.com");

  assert.deepEqual([created.status, repeated.status], [200, 200]);
  assert.equal((await created.json()).token, null);
  assert.equal((await repeated.json()).token, null);
  assert.equal((await database.db.select().from(schema.user)).length, 1);

  const [verification, notice] = sent;
  assert.equal(sent.length, 2);
  assert.match(verification?.text ?? "", /\/_auth\/api\/verify-email\?token=/);
  assert.equal(notice?.to, "ada@example.com");
  assert.match(notice?.text ?? "", /already has an account/);
  assert.match(notice?.text ?? "", /http:\/\/app\.localhost:8080\/_auth\/login$/m);
});
