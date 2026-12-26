import assert from "node:assert/strict";
import { test } from "bun:test";
import { EnvError, parseEnv } from "@/env.ts";

const valid = {
  AUTH_DATABASE_URL: "file:/data/db/auth/auth.db",
  AUTH_SECRET: "0123456789abcdef0123456789abcdef",
  APP_HOST: "app.example.com",
  AGENT_HOST: "agent.example.com",
  ADMIN_EMAIL: "Admin@Example.com",
  ADMIN_PASSWORD: "initial-password",
};

const preview = {
  PREVIEW_HOST: "preview.localhost",
  AUTH_PREVIEW_DATABASE_URL: "file:/data/db/auth/preview.db",
  AUTH_PREVIEW_SOCKET: "/run/obrador/auth/auth.sock",
};

function messageFor(source: Record<string, string | undefined>): string {
  try {
    parseEnv(source);
  } catch (error) {
    assert.ok(error instanceof EnvError);
    return error.message;
  }
  assert.fail("parseEnv accepted an invalid environment");
}

test("an empty environment names every required variable", () => {
  const message = messageFor({});
  for (const name of Object.keys(valid)) {
    assert.match(message, new RegExp(`${name}: is required`));
  }
});

test("an error never repeats a value, since several are secrets", () => {
  const message = messageFor({
    ...valid,
    AUTH_DATABASE_URL: "postgres://auth_owner:database-password@127.0.0.1/auth",
    AUTH_SECRET: "too-short-secret",
    ADMIN_PASSWORD: "pw-leak",
  });
  assert.match(message, /AUTH_DATABASE_URL/);
  assert.match(message, /AUTH_SECRET/);
  assert.match(message, /ADMIN_PASSWORD/);
  assert.doesNotMatch(message, /database-password|too-short-secret|pw-leak/);
});

test("the minimal environment gets the defaults", () => {
  const env = parseEnv(valid);
  assert.deepEqual(env.hosts, ["app.example.com", "agent.example.com"]);
  assert.equal(env.admin.email, "admin@example.com");
  assert.equal(env.mail, undefined);
  assert.equal(env.cookieDomain, undefined);
  assert.equal(env.github, undefined);
});

test("a preview needs accounts and a secret of its own", () => {
  const env = parseEnv({ ...valid, ...preview });
  assert.equal(env.preview?.host, "preview.localhost");
  assert.equal(env.preview?.databasePath, "/data/db/auth/preview.db");
  assert.notEqual(env.preview?.secret, env.secret);

  const { PREVIEW_HOST } = preview;
  const alone = messageFor({ ...valid, PREVIEW_HOST });
  assert.match(alone, /AUTH_PREVIEW_DATABASE_URL: is required when PREVIEW_HOST is set/);
  assert.match(alone, /AUTH_PREVIEW_SOCKET: is required when PREVIEW_HOST is set/);

  const shared = { AUTH_PREVIEW_DATABASE_URL: valid.AUTH_DATABASE_URL };
  assert.match(
    messageFor({ ...valid, ...preview, ...shared }),
    /must differ from AUTH_DATABASE_URL/,
  );
});

test("an optional variable passed as an empty string counts as unset", () => {
  const env = parseEnv({
    ...valid,
    PREVIEW_HOST: "",
    SMTP_URL: "",
    COOKIE_DOMAIN: "",
  });
  assert.equal(env.hosts.length, 2);
  assert.equal(env.mail, undefined);
});

test("a host keeps only its name: the port and the letter case are dropped", () => {
  const env = parseEnv({
    ...valid,
    APP_HOST: "App.Localhost:8080",
    ...preview,
    PREVIEW_HOST: "Preview.Localhost:8080",
  });
  assert.deepEqual(env.hosts, ["app.localhost", "agent.example.com"]);
  assert.equal(env.preview?.host, "preview.localhost");
});

test("a host with a scheme or a path is rejected", () => {
  assert.match(messageFor({ ...valid, APP_HOST: "https://app.example.com" }), /APP_HOST/);
  assert.match(messageFor({ ...valid, AGENT_HOST: "agent.example.com/path" }), /AGENT_HOST/);
});

test("SMTP_URL without MAIL_FROM names the missing variable", () => {
  const message = messageFor({ ...valid, SMTP_URL: "smtp://mail.example.com:587" });
  assert.match(message, /MAIL_FROM: is required when SMTP_URL is set/);
});

test("a social provider needs both its id and its secret", () => {
  const message = messageFor({ ...valid, GOOGLE_CLIENT_SECRET: "secret-value" });
  assert.match(message, /GOOGLE_CLIENT_ID: is required when GOOGLE_CLIENT_SECRET is set/);
});

test("each host variable names a host of its own, whatever its port or letter case", () => {
  const preview = messageFor({ ...valid, PREVIEW_HOST: "App.Example.com:8443" });
  assert.match(preview, /PREVIEW_HOST: must differ from APP_HOST/);

  const agent = messageFor({ ...valid, AGENT_HOST: "app.example.com" });
  assert.match(agent, /AGENT_HOST: must differ from APP_HOST/);
});

test("COOKIE_DOMAIN must cover every configured host", () => {
  const message = messageFor({
    ...valid,
    COOKIE_DOMAIN: "example.com",
    PREVIEW_HOST: "preview.other.dev",
  });
  assert.match(message, /COOKIE_DOMAIN: must be a parent domain of PREVIEW_HOST/);

  const env = parseEnv({ ...valid, COOKIE_DOMAIN: ".Example.com" });
  assert.equal(env.cookieDomain, "example.com");
});

test("AUTH_DATABASE_URL must name a local SQLite file", () => {
  const accepted = {
    "file:/data/db/auth/auth.db": "/data/db/auth/auth.db",
    "file:///data/db/auth/auth.db": "/data/db/auth/auth.db",
    "file://localhost/data/db/auth/auth.db": "/data/db/auth/auth.db",
    "file:/data/my%20db/auth.db": "/data/my db/auth.db",
    "file:auth.db": "auth.db",
  };
  for (const [url, path] of Object.entries(accepted)) {
    assert.equal(parseEnv({ ...valid, AUTH_DATABASE_URL: url }).databasePath, path);
  }

  const rejected = [
    "postgres://auth_owner:pw@127.0.0.1:5432/auth",
    "libsql://example.turso.io",
    "http://127.0.0.1:8080",
    "/data/db/auth/auth.db",
    "file:",
    "file::memory:",
    "file::memory:?cache=shared",
    "file://db-host/data/auth.db",
    "file:/data/db/auth/auth.db?mode=ro",
  ];
  for (const url of rejected) {
    const message = messageFor({ ...valid, AUTH_DATABASE_URL: url });
    assert.match(message, /AUTH_DATABASE_URL: must be a file: URL/, url);
  }
});

test("private networks are trusted proxies unless TRUSTED_PROXIES names others", () => {
  assert.ok(parseEnv(valid).trustedProxies.includes("10.0.0.0/8"));

  const env = parseEnv({ ...valid, TRUSTED_PROXIES: "10.0.0.0/8, 2001:db8::/32,203.0.113.7" });
  assert.deepEqual(env.trustedProxies, ["10.0.0.0/8", "2001:db8::/32", "203.0.113.7"]);

  const message = messageFor({ ...valid, TRUSTED_PROXIES: "10.0.0.0/8,proxy.internal" });
  assert.match(message, /TRUSTED_PROXIES: must be IP addresses or CIDR ranges/);
});

test("CLIENT_IP_HEADER must be the name of a header", () => {
  assert.equal(parseEnv({ ...valid, CLIENT_IP_HEADER: "X-Real-IP" }).clientIpHeader, "x-real-ip");
  assert.match(
    messageFor({ ...valid, CLIENT_IP_HEADER: "X-Real-IP: 1" }),
    /CLIENT_IP_HEADER: must/,
  );
});
