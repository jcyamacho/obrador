import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "bun:test";
import {
  mergeVariables,
  parseEnvFile,
  RESERVED_NAMES,
  renderEnvFile,
  systemVariables,
  validateVariable,
} from "@/app-env.ts";
import { baseEnvironment, devEnvironment, releaseEnvironment } from "@/process/child-env.ts";
import { parseConfig } from "@/config.ts";
import { renderEnvFiles } from "@/env-files.ts";
import { tempDir } from "./helpers.ts";

const tricky = {
  PLAIN: "abc123",
  URL: "https://user:p%40ss@host:5432/path?mode=require&x=1",
  SPACES: "two words",
  QUOTE: 'it\'s "quoted"',
  DOLLAR: "$HOME `id` \\n",
  MULTILINE: "-----BEGIN KEY-----\nabc\n-----END KEY-----",
  EMPTY: "",
  HASH: "a # not a comment",
};

test("an env file reads back to the same values", () => {
  const text = renderEnvFile(tricky);

  assert.deepEqual(parseEnvFile(text), tricky);
});

test("a POSIX shell that sources the file sees the same values", () => {
  const file = join(tempDir(), "app.env");
  writeFileSync(file, renderEnvFile(tricky));
  const script = `set -a; . "$1"; bun -e 'process.stdout.write(JSON.stringify(Object.fromEntries(Object.keys(JSON.parse(process.argv.at(-1))).map((k) => [k, process.env[k]]))))' "$2"`;

  const result = spawnSync("sh", ["-c", script, "sh", file, JSON.stringify(tricky)], {
    encoding: "utf8",
  });

  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(JSON.parse(result.stdout), tricky);
});

test("every reserved name is rejected as a user variable", () => {
  for (const name of [
    "DATABASE_URL",
    "NODE_ENV",
    "PORT",
    "AUTH_INTERNAL_URL",
    "APP_HOST",
    "AGENT_HOST",
  ]) {
    assert.ok(RESERVED_NAMES.includes(name), name);
    assert.match(validateVariable(name, "x") ?? "", /set by Obrador/);
  }
});

test("variable names must be shell identifiers", () => {
  assert.equal(validateVariable("STRIPE_KEY", "sk_live"), null);
  assert.notEqual(validateVariable("1BAD", "x"), null);
  assert.notEqual(validateVariable("WITH SPACE", "x"), null);
  assert.notEqual(validateVariable("A=B", "x"), null);
  assert.notEqual(validateVariable("OK", "nul\0byte"), null);
});

test("system variables win over user variables of the same name and exclude PORT", () => {
  const system = systemVariables("prod", {
    databaseUrl: "file:/data/db/prod/app.db",
    appHost: "app.example.com",
    agentHost: "agent.example.com",
  });

  const merged = mergeVariables(system, {
    DATABASE_URL: "file:/data/db/auth/auth.db",
    STRIPE_KEY: "sk",
  });

  assert.equal(merged.DATABASE_URL, "file:/data/db/prod/app.db");
  assert.equal(merged.NODE_ENV, "production");
  assert.equal(merged.AUTH_INTERNAL_URL, "http://127.0.0.1:4100");
  assert.equal(merged.STRIPE_KEY, "sk");
  assert.equal("PORT" in merged, false);
  assert.equal(
    systemVariables("dev", { databaseUrl: "x", appHost: "a", agentHost: "b" }).NODE_ENV,
    "development",
  );
});

test("a child environment holds only the base and app variables", () => {
  const base = baseEnvironment("app", {
    path: "/usr/bin",
    agentHome: "/data/agent",
    obradorHome: "/s",
  });
  const release = releaseEnvironment(
    base,
    { DATABASE_URL: "file:/data/db/prod/app.db", PATH: "/evil" },
    5003,
  );

  assert.deepEqual(Object.keys(release).sort(), [
    "DATABASE_URL",
    "HOME",
    "HOST",
    "LANG",
    "LOGNAME",
    "NITRO_HOST",
    "PATH",
    "PORT",
    "USER",
  ]);
  assert.equal(release.PATH, "/usr/bin");
  assert.equal(release.PORT, "5003");
  assert.equal(release.HOST, "127.0.0.1");
  assert.equal("GIT_REMOTE_TOKEN" in release, false);
});

test("the build environment overrides NODE_ENV but not the base variables", () => {
  const base = baseEnvironment("agent", {
    path: "/usr/bin",
    agentHome: "/data/agent",
    obradorHome: "/s",
  });

  const env = devEnvironment(
    base,
    { NODE_ENV: "development", HOME: "/evil" },
    { NODE_ENV: "production" },
  );

  assert.equal(env.NODE_ENV, "production");
  assert.equal(env.HOME, "/data/agent");
});

test("PREVIEW_HOST is a system variable only when the installation has a preview host", () => {
  const hosts = {
    databaseUrl: "file:/db",
    appHost: "app.example.com",
    agentHost: "agent.example.com",
  };

  for (const kind of ["prod", "dev"] as const) {
    const withPreview = systemVariables(kind, { ...hosts, previewHost: "preview.example.com" });
    const withoutPreview = systemVariables(kind, { ...hosts, previewHost: undefined });

    assert.equal(withPreview.PREVIEW_HOST, "preview.example.com");
    assert.equal("PREVIEW_HOST" in withoutPreview, false);
  }
  assert.match(validateVariable("PREVIEW_HOST", "x") ?? "", /set by Obrador/);
});

test("both env files carry PREVIEW_HOST when it is set, and neither when it is not", async () => {
  const filesFor = async (previewHost: string | undefined) => {
    const root = tempDir();
    const result = parseConfig({
      APP_HOST: "app.example.com",
      AGENT_HOST: "agent.example.com",
      PREVIEW_HOST: previewHost,
      OBRADOR_DATA_DIR: root,
    });
    assert.ok(result.ok);
    mkdirSync(result.config.paths.envDir, { recursive: true });
    // A value an admin saved under this name before it was reserved must not win.
    const user = { prod: { PREVIEW_HOST: "evil.example" }, dev: {} };
    await renderEnvFiles(result.config, user, { agent: undefined, app: undefined });
    const { prodEnvFile, devEnvFile } = result.config.paths;
    return [prodEnvFile, devEnvFile].map((file) => parseEnvFile(readFileSync(file, "utf8")));
  };

  const withPreview = await filesFor("preview.example.com");
  const withoutPreview = await filesFor(undefined);

  assert.deepEqual(
    withPreview.map((variables) => variables.PREVIEW_HOST),
    ["preview.example.com", "preview.example.com"],
  );
  assert.deepEqual(
    withoutPreview.map((variables) => "PREVIEW_HOST" in variables),
    [false, false],
  );
});

test("the app gets the name of the installation unless an app variable replaces it", async () => {
  const filesFor = async (siteName: string | undefined) => {
    const root = tempDir();
    const result = parseConfig({
      APP_HOST: "app.example.com",
      AGENT_HOST: "agent.example.com",
      SITE_NAME: siteName,
      OBRADOR_DATA_DIR: root,
    });
    assert.ok(result.ok);
    mkdirSync(result.config.paths.envDir, { recursive: true });
    const user = { prod: { SITE_NAME: "From the panel" }, dev: {} };
    await renderEnvFiles(result.config, user, { agent: undefined, app: undefined });
    const { prodEnvFile, devEnvFile } = result.config.paths;
    return [prodEnvFile, devEnvFile].map((file) => parseEnvFile(readFileSync(file, "utf8")));
  };
  const names = (files: Array<Record<string, string>>) => files.map((file) => file.SITE_NAME);

  assert.deepEqual(names(await filesFor("Pan's Sal")), ["From the panel", "Pan's Sal"]);
  assert.deepEqual(names(await filesFor("")), ["From the panel", undefined]);
  assert.equal(validateVariable("SITE_NAME", "x"), null);
});
