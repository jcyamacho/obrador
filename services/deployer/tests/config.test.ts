import assert from "node:assert/strict";
import { mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "bun:test";
import { parseConfig } from "@/config.ts";
import { parseGroupFile } from "@/files.ts";
import { createLineSplitter, createRotatingLog, readTail, redact, tailLines } from "@/logs.ts";
import { tempDir } from "./helpers.ts";

const required = {
  APP_HOST: "app.example.com",
  AGENT_HOST: "agent.example.com",
};

test("missing required variables are all named in the error", () => {
  const result = parseConfig({});

  assert.equal(result.ok, false);
  const message = result.ok ? "" : result.message;
  for (const name of ["APP_HOST", "AGENT_HOST"]) {
    assert.match(message, new RegExp(`${name}: is required`));
  }
});

test("defaults follow the contract", () => {
  const result = parseConfig(required);

  assert.ok(result.ok);
  const { config } = result;
  assert.equal(config.deployMode, "auto");
  assert.equal(config.agentGate, "session");
  assert.equal(config.releasesKeep, 5);
  assert.equal(config.healthTimeoutSeconds, 60);
  assert.equal(config.previewIdleMinutes, 15);
  assert.equal(config.tlsMode, "off");
  assert.equal(config.userSwitch, "sudo");
  assert.equal(config.deployerPort, 4200);
  assert.equal(config.previewHost, undefined);
  assert.equal(config.paths.socket, "/run/obrador/deployer.sock");
  assert.equal(config.paths.dynamicFile, "/run/obrador/traefik/dynamic.yml");
  assert.equal(config.paths.stateFile, "/data/state/releases.json");
  assert.equal(config.paths.prodDb, "/data/db/prod/app.db");
  assert.equal(config.paths.devDb, "/data/db/dev/app.db");
  assert.equal(config.paths.authDb, "/data/db/auth/auth.db");
  assert.equal(config.paths.authPreviewDb, "/data/db/auth/preview.db");
  assert.equal(config.paths.authSocket, "/run/obrador/auth/auth.sock");
});

test("an empty optional variable counts as unset", () => {
  const result = parseConfig({ ...required, PREVIEW_HOST: "", GIT_REMOTE_URL: "" });

  assert.ok(result.ok);
  assert.equal(result.config.previewHost, undefined);
  assert.equal(result.config.gitRemoteUrl, undefined);
});

test("invalid values name the variable", () => {
  const cases: Array<[string, string]> = [
    ["DEPLOY_MODE", "manual"],
    ["TLS_MODE", "on"],
    ["RELEASES_KEEP", "0"],
    ["PREVIEW_IDLE_MINUTES", "-1"],
    ["APP_HOST", "app.example.com/`evil`"],
  ];

  for (const [name, value] of cases) {
    const result = parseConfig({ ...required, [name]: value });
    assert.equal(result.ok, false, name);
    assert.match(result.ok ? "" : result.message, new RegExp(`${name}:`));
  }
});

test("the app, agent and preview hosts must differ", () => {
  const result = parseConfig({ ...required, AGENT_HOST: "APP.example.com" });

  assert.equal(result.ok, false);
  assert.match(result.ok ? "" : result.message, /AGENT_HOST: must differ from APP_HOST/);
});

test("tail returns the last lines without a trailing empty one", () => {
  assert.deepEqual(tailLines("a\nb\nc\n", 2), ["b", "c"]);
  assert.deepEqual(tailLines("a\nb", 10), ["a", "b"]);
  assert.deepEqual(tailLines("", 5), []);
});

test("a log rotates once it passes its size limit and keeps one old file", async () => {
  const file = join(tempDir(), "logs", "app.log");
  const log = createRotatingLog(file, 25);

  log.write("first line....\n");
  log.write("second line...\n");
  log.write("third\n");

  assert.equal(readFileSync(`${file}.1`, "utf8"), "first line....\n");
  assert.deepEqual(await readTail(file, 10), ["second line...", "third"]);
  assert.equal(statSync(file).mode & 0o077, 0);
  assert.deepEqual(await readTail(join(tempDir(), "missing.log"), 10), []);
});

test("a long log is read from its end only", async () => {
  const directory = tempDir();
  mkdirSync(directory, { recursive: true });
  const file = join(directory, "big.log");
  const lines = Array.from({ length: 40_000 }, (_, index) => `line ${index} ${"x".repeat(20)}`);
  writeFileSync(file, `${lines.join("\n")}\n`);

  const tail = await readTail(file, 3);

  assert.deepEqual(tail, lines.slice(-3));
});

test("lines split across chunks are put back together", () => {
  const seen: string[] = [];
  const splitter = createLineSplitter((line) => seen.push(line));

  splitter.push("one\ntw");
  splitter.push("o\r\nthr");
  splitter.push("ee");
  splitter.flush();

  assert.deepEqual(seen, ["one", "two", "three"]);
});

test("secret values are replaced in log text, longest first", () => {
  const text = redact("url=https://u:hunter2secret@host key=hunter2 short=ab", [
    "hunter2",
    "hunter2secret",
    "ab",
  ]);

  assert.equal(text, "url=https://u:[redacted]@host key=[redacted] short=ab");
});

test("group ids are read from /etc/group format", () => {
  const groups = parseGroupFile(
    "root:x:0:\nagent:x:1001:obrador\napp:x:1002:obrador\n# comment\nbroken\n",
  );

  assert.equal(groups.get("agent"), 1001);
  assert.equal(groups.get("app"), 1002);
  assert.equal(groups.has("broken"), false);
});

test("a log that cannot be written loses its output and does not throw", () => {
  const notADirectory = join(tempDir(), "file");
  writeFileSync(notADirectory, "");
  const log = createRotatingLog(join(notADirectory, "release.log"));

  assert.doesNotThrow(() => log.write("line\n"));
});

test("each line of a secret of several lines is redacted, also when it is printed alone", () => {
  const key = "-----BEGIN KEY-----\r\nMIIEvQIBADANBg\r\n-----END KEY-----\n";

  assert.equal(redact("  2 | MIIEvQIBADANBg", [key]), "  2 | [redacted]");
  assert.equal(redact("an unrelated line", [key]), "an unrelated line");
});
