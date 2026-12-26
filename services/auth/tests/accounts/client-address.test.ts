import assert from "node:assert/strict";
import { afterAll, test } from "bun:test";
import { createAuthGateway } from "@/accounts/better-auth.ts";
import { parseEnv } from "@/env.ts";
import { openTestDatabase } from "../test-database.ts";

const env = parseEnv({
  AUTH_DATABASE_URL: "file:/data/db/auth/auth.db",
  AUTH_SECRET: "k9!vQ2#xL7@mZ4$wN8^bT1&cR5*dY3(e",
  APP_HOST: "app.localhost",
  AGENT_HOST: "agent.localhost",
  ADMIN_EMAIL: "admin@example.com",
  ADMIN_PASSWORD: "initial-password",
  CLIENT_IP_HEADER: "X-Real-IP",
});

const database = await openTestDatabase();
const auth = createAuthGateway({
  scope: "website",
  hosts: env.hosts,
  secret: env.secret,
  env,
  db: database.db,
  mailer: undefined,
  isSignupEnabled: async () => true,
});

afterAll(() => database.close());

test("CLIENT_IP_HEADER gives each client a limit when the proxies have changing public addresses", async () => {
  const host = "app.localhost";
  const origin = `http://${host}`;
  let proxyAddress = 0;

  const attempt = async (clientAddress: string) => {
    proxyAddress += 1;
    const request = new Request(`${origin}/_auth/api/sign-in/email`, {
      method: "POST",
      headers: {
        host,
        origin,
        "content-type": "application/json",
        "x-forwarded-host": host,
        "x-forwarded-proto": "http",
        "x-forwarded-for": `${clientAddress}, 198.51.100.${proxyAddress}, 10.0.0.7`,
        "x-real-ip": clientAddress,
      },
      body: JSON.stringify({ email: "nobody@example.com", password: "wrong-password" }),
    });
    const response = await auth.handle(request, { proto: "http", host, origin });
    return response.status;
  };

  const allowed = [
    await attempt("192.0.2.10"),
    await attempt("192.0.2.10"),
    await attempt("192.0.2.10"),
  ];
  assert.deepEqual(allowed, [401, 401, 401]);
  assert.equal(await attempt("192.0.2.10"), 429);
  assert.equal(await attempt("192.0.2.20"), 401);
});
