import assert from "node:assert/strict";
import { afterAll, test } from "bun:test";
import { generateId } from "better-auth";
import { hashPassword } from "better-auth/crypto";
import { eq, sql } from "drizzle-orm";
import { createAuthGateway } from "./auth.ts";
import { bootstrapAdmin } from "./bootstrap.ts";
import * as schema from "./db/schema.ts";
import { parseEnv } from "./env.ts";
import { createRouter } from "./router.ts";
import { createSettingsStore } from "./settings.ts";
import { openTestDatabase } from "./test-database.ts";

// The whole server except the listener, on a real SQLite file: the real driver,
// pragmas, migrations, bootstrap, Better Auth instances, router and hooks.
const env = parseEnv({
  AUTH_DATABASE_URL: "file:/data/db/auth/auth.db",
  AUTH_SECRET: "k9!vQ2#xL7@mZ4$wN8^bT1&cR5*dY3(e",
  APP_HOST: "app.localhost",
  AGENT_HOST: "agent.localhost",
  ADMIN_EMAIL: "admin@example.com",
  ADMIN_PASSWORD: "initial-password",
});

const database = await openTestDatabase();
const { db } = database;
const settings = createSettingsStore(db);
const bootstrapDeps = { db, admin: env.admin, hashPassword, newId: () => generateId() };

const auth = createAuthGateway({
  env,
  db,
  mailer: undefined,
  isSignupEnabled: async () => (await settings.get()).signupEnabled,
  clearMustChangePassword: async (userId) => {
    await db
      .update(schema.user)
      .set({ mustChangePassword: false })
      .where(eq(schema.user.id, userId));
  },
});

const handle = createRouter({
  hosts: env.hosts,
  agentHost: env.agentHost,
  auth,
  settings,
  pingDatabase: async () => {
    await db.run(sql`select 1`);
  },
  recoveryEnabled: false,
  providers: [],
  newNonce: () => "test-nonce",
});

afterAll(() => database.close());

let clientAddress = 0;

type Call = { host?: string; proto?: string; cookie?: string; body?: unknown; uri?: string };

// A request as Traefik forwards it. Each one comes from its own client address
// so that Better Auth's per-address rate limit does not couple the tests.
function call(path: string, options: Call = {}): Promise<Response> {
  const host = options.host ?? "app.localhost";
  const proto = options.proto ?? "http";
  clientAddress += 1;
  const headers: Record<string, string> = {
    host,
    "x-forwarded-host": host,
    "x-forwarded-proto": proto,
    "x-forwarded-for": `198.51.100.${clientAddress}`,
    origin: `${proto}://${host}`,
  };
  if (options.cookie !== undefined) {
    headers.cookie = options.cookie;
  }
  if (options.uri !== undefined) {
    headers["x-forwarded-uri"] = options.uri;
  }
  if (options.body !== undefined) {
    headers["content-type"] = "application/json";
  }
  return handle(
    new Request(`http://auth.internal${path}`, {
      method: options.body === undefined ? "GET" : "POST",
      headers,
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
    }),
  );
}

function cookieHeader(response: Response): string {
  return response.headers
    .getSetCookie()
    .map((cookie) => cookie.split(";")[0])
    .join("; ");
}

async function signIn(email: string, password: string, options: Call = {}) {
  const response = await call("/_auth/api/sign-in/email", {
    ...options,
    body: { email, password },
  });
  return { response, cookie: cookieHeader(response) };
}

let adminCookie = "";

test("the migrations create the schema and the health check sees the database", async () => {
  const response = await call("/_auth/healthz");
  assert.equal(response.status, 200);
  assert.deepEqual(await (await call("/_auth/settings")).json(), {
    signupEnabled: true,
    recoveryEnabled: false,
  });
});

test("the first start creates the admin and a second start changes nothing", async () => {
  assert.deepEqual(await bootstrapAdmin(bootstrapDeps), { kind: "create" });
  assert.deepEqual(await bootstrapAdmin(bootstrapDeps), { kind: "none" });

  const users = await db.select().from(schema.user);
  assert.equal(users.length, 1);
  assert.equal(users[0]?.role, "admin");
  assert.equal(users[0]?.mustChangePassword, true);
});

test("the bootstrap admin signs in over HTTP with a cookie that is not Secure", async () => {
  const { response, cookie } = await signIn("admin@example.com", "initial-password");
  assert.equal(response.status, 200);
  const setCookie = response.headers.getSetCookie().join("\n");
  assert.match(setCookie, /^better-auth\.session_token=/m);
  assert.doesNotMatch(setCookie, /Secure/i);
  assert.doesNotMatch(setCookie, /Domain=/i);
  adminCookie = cookie;

  const session = await (await call("/_auth/api/get-session", { cookie })).json();
  assert.equal(session.user.email, "admin@example.com");
  assert.equal(session.user.role, "admin");
  assert.equal(session.user.mustChangePassword, true);
});

test("behind HTTPS the session cookie is Secure and only read as such", async () => {
  const { response, cookie } = await signIn("admin@example.com", "initial-password", {
    proto: "https",
  });
  assert.equal(response.status, 200);
  const setCookie = response.headers.getSetCookie().join("\n");
  assert.match(setCookie, /^__Secure-better-auth\.session_token=.*Secure/im);

  const overHttps = await call("/_auth/api/get-session", { cookie, proto: "https" });
  assert.equal((await overHttps.json()).user.email, "admin@example.com");
  const overHttp = await call("/_auth/api/get-session", { cookie, proto: "http" });
  assert.equal(await overHttp.json(), null);
});

test("while the initial password stands, verify sends the admin to change it", async () => {
  const response = await call("/_auth/verify?role=admin", {
    host: "app.localhost",
    cookie: adminCookie,
    uri: "/_obrador/",
  });
  assert.equal(response.status, 302);
  assert.equal(
    response.headers.get("location"),
    "http://app.localhost/_auth/change-password?redirect=%2F_obrador%2F",
  );
});

test("a failed password change keeps the flag; a successful one clears it", async () => {
  const wrong = await call("/_auth/api/change-password", {
    cookie: adminCookie,
    body: { currentPassword: "not-the-password", newPassword: "a-new-password" },
  });
  assert.equal(wrong.status, 400);
  const stillRequired = await (
    await call("/_auth/api/get-session", { cookie: adminCookie })
  ).json();
  assert.equal(stillRequired.user.mustChangePassword, true);

  const changed = await call("/_auth/api/change-password", {
    cookie: adminCookie,
    body: { currentPassword: "initial-password", newPassword: "a-new-password" },
  });
  assert.equal(changed.status, 200);
  const session = await (await call("/_auth/api/get-session", { cookie: adminCookie })).json();
  assert.equal(session.user.mustChangePassword, false);
});

test("verify then lets the admin through with the identity headers", async () => {
  const response = await call("/_auth/verify?role=admin", { cookie: adminCookie, uri: "/" });
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("x-auth-user-email"), "admin@example.com");
  assert.equal(response.headers.get("x-auth-user-role"), "admin");
  assert.ok(response.headers.get("x-auth-user-id"));
});

test("verify without a session redirects to the login page", async () => {
  const response = await call("/_auth/verify?role=admin", { host: "agent.localhost", uri: "/x" });
  assert.equal(response.status, 302);
  assert.equal(
    response.headers.get("location"),
    "http://agent.localhost/_auth/login?redirect=%2Fx",
  );
});

test("sign-up follows the stored setting, which only an admin can change", async () => {
  const closed = await call("/_auth/settings", {
    cookie: adminCookie,
    body: { signupEnabled: false },
  });
  assert.equal(closed.status, 200);
  assert.deepEqual(await (await call("/_auth/settings")).json(), {
    signupEnabled: false,
    recoveryEnabled: false,
  });

  const newUser = { name: "Ada", email: "ada@example.com", password: "ada-password-1" };
  const refused = await call("/_auth/api/sign-up/email", { body: newUser });
  assert.equal(refused.status, 403);
  assert.equal((await refused.json()).code, "SIGNUP_DISABLED");
  assert.match(await (await call("/_auth/signup")).text(), /Sign-up is closed/);

  const reopened = await call("/_auth/settings", {
    cookie: adminCookie,
    body: { signupEnabled: true },
  });
  assert.equal(reopened.status, 200);
  const accepted = await call("/_auth/api/sign-up/email", { body: newUser });
  assert.equal(accepted.status, 200);
  const userCookie = cookieHeader(accepted);

  const session = await (await call("/_auth/api/get-session", { cookie: userCookie })).json();
  assert.equal(session.user.role, "user");
  assert.equal(session.user.mustChangePassword, false);

  const denied = await call("/_auth/settings", {
    cookie: userCookie,
    body: { signupEnabled: false },
  });
  assert.equal(denied.status, 403);
  const gate = await call("/_auth/verify?role=admin", { cookie: userCookie, uri: "/" });
  assert.equal(gate.status, 403);
});

test("a visitor cannot set the role or the password flag at sign-up", async () => {
  const account = { name: "Eve", email: "eve@example.com", password: "eve-password-1" };
  const stored = () => db.select().from(schema.user).where(eq(schema.user.email, account.email));

  const asAdmin = await call("/_auth/api/sign-up/email", { body: { ...account, role: "admin" } });
  assert.equal(asAdmin.status, 400);
  assert.deepEqual(await stored(), []);

  await call("/_auth/api/sign-up/email", { body: { ...account, mustChangePassword: true } });
  const rows = await stored();
  assert.equal(rows[0]?.role, "user");
  assert.equal(rows[0]?.mustChangePassword, false);
});

test("email addresses match whatever their letter case", async () => {
  const { response } = await signIn("ADA@Example.COM", "ada-password-1");
  assert.equal(response.status, 200);

  const duplicate = await call("/_auth/api/sign-up/email", {
    body: { name: "Ada again", email: "Ada@Example.com", password: "ada-password-2" },
  });
  assert.equal(duplicate.status, 422);
  assert.equal((await duplicate.json()).code, "USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL");
});

test("two sign-ups racing for one address end with one account and no server error", async () => {
  const account = { name: "Race", email: "race@example.com", password: "race-password-1" };
  const responses = await Promise.all([
    call("/_auth/api/sign-up/email", { body: account }),
    call("/_auth/api/sign-up/email", { body: account }),
  ]);
  const statuses = responses.map((response) => response.status).sort();
  assert.deepEqual(statuses, [200, 422]);

  const rows = await db.select().from(schema.user).where(eq(schema.user.email, account.email));
  assert.equal(rows.length, 1);
});

test("an admin manages users through the Admin plugin endpoints", async () => {
  const list = await call("/_auth/api/admin/list-users?limit=10", { cookie: adminCookie });
  assert.equal(list.status, 200);
  const body = await list.json();
  const emails = body.users.map((entry: { email: string }) => entry.email);
  assert.ok(emails.includes("ada@example.com"));
});

test("when no admin is left, a restart restores the ADMIN_EMAIL account from the environment", async () => {
  await db
    .update(schema.user)
    .set({ role: "user" })
    .where(eq(schema.user.email, "admin@example.com"));

  const action = await bootstrapAdmin(bootstrapDeps);
  assert.equal(action.kind, "promote");

  const stale = await (await call("/_auth/api/get-session", { cookie: adminCookie })).json();
  assert.equal(stale, null);

  const { response, cookie } = await signIn("admin@example.com", "initial-password");
  assert.equal(response.status, 200);
  const session = await (await call("/_auth/api/get-session", { cookie })).json();
  assert.equal(session.user.role, "admin");
  assert.equal(session.user.mustChangePassword, true);
});
