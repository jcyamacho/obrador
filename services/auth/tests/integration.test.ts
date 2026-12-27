import assert from "node:assert/strict";
import { afterAll, test } from "bun:test";
import { hashPassword } from "better-auth/crypto";
import { desc, eq, sql } from "drizzle-orm";
import { bootstrapAdmin } from "@/accounts/bootstrap.ts";
import { findSessionUser } from "@/accounts/session-user.ts";
import {
  ensureTestAccounts,
  readTestAccounts,
  resetTestAccounts,
} from "@/accounts/test-accounts.ts";
import { createApp } from "@/app.ts";
import { createAccounts, newId } from "@/create-accounts.ts";
import * as schema from "@/db/schema.ts";
import { parseEnv } from "@/env.ts";
import { openTestDatabase } from "./test-database.ts";

// The whole server except the listener, on two real SQLite files: the real driver,
// pragmas, migrations, bootstrap, Better Auth instances, routes and hooks.
const env = parseEnv({
  AUTH_DATABASE_URL: "file:/data/db/auth/auth.db",
  AUTH_SECRET: "k9!vQ2#xL7@mZ4$wN8^bT1&cR5*dY3(e",
  APP_HOST: "app.localhost",
  AGENT_HOST: "agent.localhost",
  PREVIEW_HOST: "preview.localhost",
  AUTH_PREVIEW_DATABASE_URL: "file:/data/db/auth/preview.db",
  AUTH_PREVIEW_SOCKET: "/run/obrador/auth/auth.sock",
  ADMIN_EMAIL: "admin@example.com",
  ADMIN_PASSWORD: "initial-password",
});

const database = await openTestDatabase();
const { db } = database;
const bootstrapDeps = { db, admin: env.admin, hashPassword, newId };

assert.ok(env.preview);
const previewDatabase = await openTestDatabase();
const previewDb = previewDatabase.db;
const testAccountsDeps = { previewDb, hashPassword, newId };

const app = createApp({
  hosts: env.hosts,
  agentHost: env.agentHost,
  siteName: env.siteName,
  website: createAccounts({
    db,
    scope: "website",
    hosts: env.hosts,
    secret: env.secret,
    defaults: { signupEnabled: true },
    env,
    mailer: undefined,
  }),
  preview: {
    host: env.preview.host,
    accounts: createAccounts({
      db: previewDb,
      scope: "preview",
      hosts: [env.preview.host],
      secret: env.preview.secret,
      defaults: { signupEnabled: false },
      env,
      mailer: undefined,
    }),
  },
  secret: env.secret,
  pingDatabase: async () => {
    await db.run(sql`select 1`);
  },
  recoveryEnabled: false,
  findSessionUser: (sessionId) => findSessionUser(db, sessionId),
});

afterAll(async () => {
  await database.close();
  await previewDatabase.close();
});

let clientAddress = 0;

type Call = {
  host?: string;
  proto?: string;
  cookie?: string;
  body?: unknown;
  uri?: string;
  forwardedFor?: string;
  origin?: string;
};

// A request as Traefik forwards it. Each one comes from its own client address
// so that Better Auth's per-address rate limit does not couple the tests.
async function call(path: string, options: Call = {}): Promise<Response> {
  const host = options.host ?? "app.localhost";
  const proto = options.proto ?? "http";
  clientAddress += 1;
  const headers: Record<string, string> = {
    host,
    "x-forwarded-host": host,
    "x-forwarded-proto": proto,
    "x-forwarded-for": options.forwardedFor ?? `198.51.100.${clientAddress}`,
    origin: options.origin ?? `${proto}://${host}`,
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
  return app.fetch(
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

test("the browser keeps the session cookie longer than a session that is not used", async () => {
  const { response, cookie } = await signIn("admin@example.com", "initial-password");
  assert.match(response.headers.getSetCookie().join("\n"), /session_token=.*Max-Age=34560000/);

  const [session] = await db.select().from(schema.session).orderBy(desc(schema.session.createdAt));
  assert.ok(session);
  const days = (session.expiresAt.getTime() - Date.now()) / (24 * 60 * 60 * 1000);
  assert.ok(days > 6 && days <= 7);

  const signedOut = await call("/_auth/api/sign-out", { cookie, body: {} });
  assert.match(signedOut.headers.getSetCookie().join("\n"), /session_token=.*Max-Age=0/);
});

test("while the initial password stands, an admin cannot administer accounts", async () => {
  const user = { email: "second@example.com", password: "a-password", name: "Second" };
  const requests: [string, unknown][] = [
    ["/_auth/api/admin/list-users", undefined],
    ["/_auth/api/admin/create-user", { ...user, role: "admin" }],
    ["/_auth/settings", { signupEnabled: false }],
    ["/_auth/users/any-id/temporary-password", {}],
  ];
  for (const [path, body] of requests) {
    const response = await call(path, { cookie: adminCookie, body });
    assert.equal(response.status, 403, path);
    assert.equal((await response.json()).message, "Change your password first.", path);
  }
  assert.equal((await db.select().from(schema.user)).length, 1);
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

test("the user list is searched by a part of the email and paged, with the total that matches", async () => {
  const query = "searchField=email&searchOperator=contains&sortBy=createdAt&sortDirection=desc";
  const list = async (search: string, offset: number) => {
    const path = `/_auth/api/admin/list-users?${query}&searchValue=${search}&limit=1&offset=${offset}`;
    const { users, total } = await (await call(path, { cookie: adminCookie })).json();
    return { emails: users.map((entry: { email: string }) => entry.email), total };
  };

  assert.deepEqual(await list("ADA@", 0), { emails: ["ada@example.com"], total: 1 });
  const first = await list("example.com", 0);
  const second = await list("example.com", 1);
  assert.ok(first.total > 1);
  assert.equal(second.total, first.total);
  assert.notDeepEqual(second.emails, first.emails);
});

async function sessionOf(cookie: string) {
  return (await call("/_auth/api/get-session", { cookie })).json();
}

/** Signs a new user up and returns the id and the cookie of the open session. */
async function signUp(email: string, password: string) {
  const response = await call("/_auth/api/sign-up/email", {
    body: { name: "Someone", email, password },
  });
  assert.equal(response.status, 200);
  const { user } = await response.json();
  return { id: String(user.id), cookie: cookieHeader(response) };
}

async function resetPassword(userId: string): Promise<string> {
  const response = await call(`/_auth/users/${userId}/temporary-password`, {
    cookie: adminCookie,
    body: {},
  });
  assert.equal(response.status, 200);
  const { temporaryPassword } = await response.json();
  return temporaryPassword;
}

test("a reset ends the sessions and leaves a password that must be changed", async () => {
  const user = await signUp("reset@example.com", "own-password-1");
  const temporary = await resetPassword(user.id);
  assert.match(temporary, /^[A-Za-z0-9]{16}$/);
  assert.notEqual(await resetPassword(user.id), temporary);

  const current = await resetPassword(user.id);
  assert.equal(await sessionOf(user.cookie), null);
  assert.equal((await signIn("reset@example.com", "own-password-1")).response.status, 401);

  const { response, cookie } = await signIn("reset@example.com", current);
  assert.equal(response.status, 200);
  assert.equal((await sessionOf(cookie)).user.mustChangePassword, true);

  const changed = await call("/_auth/api/change-password", {
    cookie,
    body: { currentPassword: current, newPassword: "own-password-2" },
  });
  assert.equal(changed.status, 200);
  assert.equal((await sessionOf(cookie)).user.mustChangePassword, false);
});

test("a reset gives a password to a user who only had a social account", async () => {
  const user = await signUp("social@example.com", "own-password-1");
  await db.delete(schema.account).where(eq(schema.account.userId, user.id));

  const temporary = await resetPassword(user.id);
  assert.equal((await signIn("social@example.com", temporary)).response.status, 200);
});

test("a blocked user is signed out and cannot sign in until unblocked", async () => {
  const user = await signUp("blocked@example.com", "own-password-1");
  const blocked = await call("/_auth/api/admin/ban-user", {
    cookie: adminCookie,
    body: { userId: user.id },
  });
  assert.equal(blocked.status, 200);
  assert.equal(await sessionOf(user.cookie), null);

  const refused = await signIn("blocked@example.com", "own-password-1");
  assert.equal(refused.response.status, 403);
  assert.equal((await refused.response.json()).code, "BANNED_USER");

  const temporary = await resetPassword(user.id);
  assert.equal((await signIn("blocked@example.com", temporary)).response.status, 403);

  const unblocked = await call("/_auth/api/admin/unban-user", {
    cookie: adminCookie,
    body: { userId: user.id },
  });
  assert.equal(unblocked.status, 200);
  assert.equal((await signIn("blocked@example.com", temporary)).response.status, 200);
});

test("a deleted user is signed out and leaves no account behind", async () => {
  const user = await signUp("deleted@example.com", "own-password-1");
  const deleted = await call("/_auth/api/admin/remove-user", {
    cookie: adminCookie,
    body: { userId: user.id },
  });
  assert.equal(deleted.status, 200);
  assert.equal(await sessionOf(user.cookie), null);
  assert.equal((await signIn("deleted@example.com", "own-password-1")).response.status, 401);

  const accounts = await db.select().from(schema.account).where(eq(schema.account.userId, user.id));
  assert.deepEqual(accounts, []);
});

test("admins cannot block or delete themselves", async () => {
  const { user } = await sessionOf(adminCookie);
  for (const action of ["ban-user", "remove-user"]) {
    const refused = await call(`/_auth/api/admin/${action}`, {
      cookie: adminCookie,
      body: { userId: user.id },
    });
    assert.equal(refused.status, 400, action);
  }
  assert.equal((await sessionOf(adminCookie)).user.id, user.id);
});

const PREVIEW = "preview.localhost";

/** The test accounts of the preview, as the deployer reads them. */
async function testAccounts() {
  await ensureTestAccounts(testAccountsDeps);
  const [user, admin] = await readTestAccounts(previewDb);
  assert.ok(user && admin);
  return { user, admin };
}

/** A cookie of the preview under the names that the other hosts read. */
function renamed(previewCookie: string): string {
  return previewCookie.replaceAll("obrador-preview.", "better-auth.");
}

async function signInAsTestAdmin(): Promise<string> {
  const { admin } = await testAccounts();
  const { response, cookie } = await signIn(admin.email, admin.password, { host: PREVIEW });
  assert.equal(response.status, 200);
  return cookie;
}

test("the test admin administers the preview with the real pages' requests", async () => {
  const cookie = await signInAsTestAdmin();
  const preview = { host: PREVIEW, cookie };

  const { users } = await (await call("/_auth/api/admin/list-users", preview)).json();
  const emails = users.map((entry: { email: string }) => entry.email).sort();
  assert.deepEqual(emails, ["admin@preview.test", "user@preview.test"]);

  const { user } = await testAccounts();
  const reset = await call(`/_auth/users/${user.id}/temporary-password`, { ...preview, body: {} });
  const { temporaryPassword } = await reset.json();
  assert.equal(
    (await signIn(user.email, temporaryPassword, { host: PREVIEW })).response.status,
    200,
  );
});

test("the session of the test admin opens nothing outside the preview", async () => {
  const cookie = await signInAsTestAdmin();
  const stolen = `${cookie}; ${renamed(cookie)}`;

  for (const host of ["app.localhost", "agent.localhost"]) {
    const session = await call("/_auth/api/get-session", { host, cookie: stolen });
    assert.equal(await session.json(), null, host);
    const verified = await call("/_auth/verify?role=admin", { host, cookie: stolen, uri: "/" });
    assert.equal(verified.status, 302, host);
    const users = await call("/_auth/api/admin/list-users", { host, cookie: stolen });
    assert.equal(users.status, 401, host);
  }
  const code = await call("/_auth/preview/open", { host: "agent.localhost", cookie: stolen });
  assert.equal(location(code).pathname, "/_auth/login");
});

test("the check of the agent and the panel refuses a request that names the preview", async () => {
  // A client can send X-Forwarded-Host itself when a platform's proxy passes it on.
  const cookie = await signInAsTestAdmin();
  const response = await call("/_auth/verify?role=admin", { host: PREVIEW, cookie, uri: "/" });
  assert.equal(response.status, 403);
  assert.equal(response.headers.get("x-auth-user-email"), null);
});

test("what the test admin changes in the preview does not reach the website's accounts", async () => {
  const cookie = await signInAsTestAdmin();
  const preview = { host: PREVIEW, cookie };
  const real = await signUp("customer@example.com", "own-password-1");

  const password = await call(`/_auth/users/${real.id}/temporary-password`, {
    ...preview,
    body: {},
  });
  assert.equal(password.status, 404);
  for (const action of ["ban-user", "remove-user"]) {
    const response = await call(`/_auth/api/admin/${action}`, {
      ...preview,
      body: { userId: real.id },
    });
    assert.notEqual(response.status, 200, action);
  }
  assert.equal((await sessionOf(real.cookie)).user.id, real.id);

  const signup = async (host: string) =>
    (await (await call("/_auth/settings", { host })).json()).signupEnabled;
  assert.deepEqual([await signup(PREVIEW), await signup("app.localhost")], [false, true]);
  await call("/_auth/settings", { cookie: adminCookie, body: { signupEnabled: false } });
  await call("/_auth/settings", { ...preview, body: { signupEnabled: true } });
  assert.deepEqual([await signup(PREVIEW), await signup("app.localhost")], [true, false]);
  await call("/_auth/settings", { cookie: adminCookie, body: { signupEnabled: true } });
});

test("a page of the preview cannot use an admin's session on the other hosts", async () => {
  const origin = "http://preview.localhost";
  for (const host of ["app.localhost", "agent.localhost"]) {
    const session = { host, cookie: adminCookie, origin };
    const signOut = await call("/_auth/api/sign-out", { ...session, body: {} });
    assert.equal(signOut.status, 403, host);
    const settings = { ...session, body: { signupEnabled: false } };
    assert.equal((await call("/_auth/settings", settings)).status, 403, host);
  }
  assert.equal((await sessionOf(adminCookie)).user.email, "admin@example.com");
});

test("the accounts of the website do not work in the preview", async () => {
  const { response } = await signIn("admin@example.com", "a-new-password", { host: PREVIEW });
  assert.equal(response.status, 401);

  const cookie = `${adminCookie}; ${adminCookie.replaceAll("better-auth.", "obrador-preview.")}`;
  const session = await call("/_auth/api/get-session", { host: PREVIEW, cookie });
  assert.equal(await session.json(), null);
});

test("a reset brings the test accounts back and removes everything else of the preview", async () => {
  const cookie = await signInAsTestAdmin();
  const before = await testAccounts();
  await call("/_auth/settings", { host: PREVIEW, cookie, body: { signupEnabled: true } });
  const guest = { name: "Guest", email: "guest@example.com", password: "own-password-1" };
  const joined = await call("/_auth/api/sign-up/email", { host: PREVIEW, body: guest });
  assert.equal(joined.status, 200);
  await previewDb.delete(schema.user).where(eq(schema.user.id, before.user.id));
  await previewDb.update(schema.user).set({ role: "user", banned: true });

  await resetTestAccounts(testAccountsDeps);
  assert.equal(await ensureTestAccounts(testAccountsDeps), "kept");

  const after = await testAccounts();
  assert.deepEqual([after.user.id, after.admin.id], [before.user.id, before.admin.id]);
  assert.notEqual(after.admin.password, before.admin.password);
  const users = await previewDb.select().from(schema.user);
  assert.deepEqual(users.map((row) => row.role).sort(), ["admin", "user"]);

  const old = await call("/_auth/api/get-session", { host: PREVIEW, cookie });
  assert.equal(await old.json(), null);
  assert.ok(await signInAsTestAdmin());
  const settings = await (await call("/_auth/settings", { host: PREVIEW })).json();
  assert.equal(settings.signupEnabled, false);
});

function location(response: Response): URL {
  assert.equal(response.status, 302);
  return new URL(response.headers.get("location") ?? "");
}

function gate(cookie: string | undefined, uri = "/") {
  return call("/_auth/verify/preview", { host: "preview.localhost:8080", cookie, uri });
}

/** Follows the redirects from the preview host to the agent host and back, as a browser does. */
async function openPreview(agentCookie: string, uri = "/") {
  const toAgent = location(await gate(undefined, uri));
  const toPreview = location(
    await call(`${toAgent.pathname}${toAgent.search}`, { host: toAgent.host, cookie: agentCookie }),
  );
  const entered = await call(`${toPreview.pathname}${toPreview.search}`, { host: toPreview.host });
  return { toAgent, toPreview, entered, pass: cookieHeader(entered) };
}

test("an admin of the agent host gets into the preview, back to the page and signed out", async () => {
  const { toAgent, toPreview, entered, pass } = await openPreview(adminCookie, "/shop?tab=new");
  assert.equal(toAgent.origin, "http://agent.localhost:8080");
  assert.equal(toPreview.origin, "http://preview.localhost:8080");
  assert.equal(location(entered).href, "http://preview.localhost:8080/shop?tab=new");
  assert.match(entered.headers.getSetCookie().join(), /HttpOnly/);

  const allowed = await gate(pass);
  assert.equal(allowed.status, 200);
  assert.equal(allowed.headers.get("x-auth-user-email"), null);

  const session = await call("/_auth/api/get-session", { host: "preview.localhost", cookie: pass });
  assert.equal(await session.json(), null);
});

test("in the preview a person signs in and out as another user and keeps the access", async () => {
  const { user } = await testAccounts();
  const { pass } = await openPreview(adminCookie);
  const host = "preview.localhost";

  const { cookie } = await signIn(user.email, user.password, { host });
  const both = `${adminCookie}; ${pass}; ${cookie}`;
  const signedIn = await (await call("/_auth/api/get-session", { host, cookie: both })).json();
  assert.equal(signedIn.user.email, user.email);
  assert.equal((await gate(both)).status, 200);

  const signedOut = await call("/_auth/api/sign-out", { host, cookie: both, body: {} });
  assert.equal(signedOut.status, 200);
  assert.equal(await (await call("/_auth/api/get-session", { host, cookie: both })).json(), null);
  assert.equal((await gate(both)).status, 200);
  assert.equal((await sessionOf(adminCookie)).user.email, "admin@example.com");
});

test("only the pass opens the preview, and it opens nothing else", async () => {
  const { pass } = await openPreview(adminCookie);
  const host = "preview.localhost";
  const { admin } = await testAccounts();
  const site = await signIn(admin.email, admin.password, { host });
  assert.equal(site.response.status, 200);
  assert.equal((await gate(site.cookie)).status, 302);
  assert.equal((await gate(adminCookie)).status, 302);
  assert.equal((await gate(`${pass.slice(0, -6)}AAAAA%3D`)).status, 302);

  const agent = { host: "agent.localhost", cookie: pass, uri: "/" };
  assert.equal((await call("/_auth/verify?role=admin", agent)).status, 302);
});

test("the pass ends with the admin's session or role", async () => {
  const own = await signUp("second-admin@example.com", "own-password-1");
  const setRole = (role: string) =>
    db.update(schema.user).set({ role }).where(eq(schema.user.id, own.id));
  await setRole("admin");

  const { pass } = await openPreview(own.cookie);
  assert.equal((await gate(pass)).status, 200);
  await setRole("user");
  assert.equal((await gate(pass)).status, 302);
  await setRole("admin");
  assert.equal((await gate(pass)).status, 200);

  await call("/_auth/api/sign-out", { cookie: own.cookie, body: {} });
  assert.equal((await gate(pass)).status, 302);
  await setRole("user");
});

test("the agent host gives a code only to an admin, and the code works once", async () => {
  const open = "/_auth/preview/open?redirect=%2Fshop";
  const host = "agent.localhost";
  const visitor = location(await call(open, { host }));
  assert.equal(visitor.pathname, "/_auth/login");
  assert.equal(visitor.searchParams.get("redirect"), open);

  const user = await signUp("curious@example.com", "own-password-1");
  assert.equal((await call(open, { host, cookie: user.cookie })).status, 403);
  assert.equal((await call(open, { host: "app.localhost", cookie: adminCookie })).status, 404);

  const enter = location(await call(open, { host, cookie: adminCookie }));
  const enterPath = `${enter.pathname}${enter.search}`;
  assert.equal((await call(enterPath, { host })).status, 404);
  const first = await call(enterPath, { host: enter.host });
  const second = await call(enterPath, { host: enter.host });
  assert.equal(first.headers.getSetCookie().length, 1);
  assert.deepEqual(second.headers.getSetCookie(), []);
  assert.equal(location(second).pathname, "/shop");
});

test("the preview routes never redirect to another site", async () => {
  const evil = encodeURIComponent("//evil.example/");
  const opened = await call(`/_auth/preview/open?redirect=${evil}`, {
    host: "agent.localhost",
    cookie: adminCookie,
  });
  assert.equal(location(opened).searchParams.get("redirect"), "/");
  const entered = await call(`/_auth/preview/enter?redirect=${evil}`, {
    host: "preview.localhost",
  });
  assert.equal(location(entered).href, "http://preview.localhost/");
});

test("behind HTTPS the pass is Secure and bound to the preview host", async () => {
  const { cookie } = await signIn("admin@example.com", "a-new-password", { proto: "https" });
  const opened = await call("/_auth/preview/open", {
    host: "agent.localhost",
    proto: "https",
    cookie,
  });
  const enter = location(opened);
  assert.equal(enter.protocol, "https:");
  const entered = await call(`${enter.pathname}${enter.search}`, {
    host: enter.host,
    proto: "https",
  });
  assert.match(entered.headers.getSetCookie().join(), /^__Host-obrador_preview_pass=.*Secure/);

  const allowed = await call("/_auth/verify/preview", {
    host: enter.host,
    proto: "wss",
    cookie: cookieHeader(entered),
  });
  assert.equal(allowed.status, 200);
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

test("a blocked admin does not count as an admin who is left", async () => {
  await db
    .update(schema.user)
    .set({ banned: true })
    .where(eq(schema.user.email, "admin@example.com"));

  assert.equal((await bootstrapAdmin(bootstrapDeps)).kind, "promote");
  const { response } = await signIn("admin@example.com", "initial-password");
  assert.equal(response.status, 200);
});

test("clients behind the same platform proxy have separate sign-in limits", async () => {
  const attempt = async (forwardedFor: string) => {
    const { response } = await signIn("nobody@example.com", "wrong-password", { forwardedFor });
    return response.status;
  };
  const noisy = "203.0.113.10, 10.0.0.7";

  const allowed = [await attempt(noisy), await attempt(noisy), await attempt(noisy)];
  assert.deepEqual(allowed, [401, 401, 401]);
  assert.equal(await attempt(noisy), 429);

  // A value that the client sent itself comes first in the chain and gives no new limit.
  assert.equal(await attempt("192.0.2.99, 203.0.113.10, 10.0.0.7"), 429);
  assert.equal(await attempt("203.0.113.20, 10.0.0.7"), 401);
});

test("in the preview, somebody can sign in with several accounts in a row", async () => {
  const statuses: number[] = [];
  for (let attempt = 0; attempt < 10; attempt += 1) {
    const { response } = await signIn("nobody@example.com", "wrong-password", {
      host: "preview.localhost",
      forwardedFor: "203.0.113.30, 10.0.0.7",
    });
    statuses.push(response.status);
  }

  assert.deepEqual(new Set(statuses), new Set([401]));
});
