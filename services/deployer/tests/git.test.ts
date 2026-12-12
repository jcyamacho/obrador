import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "bun:test";
import { resolvePaths } from "../src/config.ts";
import { createGitMirror } from "../src/git/mirror.ts";
import type { PipelineDeps, Run } from "../src/pipeline/context.ts";
import { assertCleanTree, exportCommit, resolveMain } from "../src/pipeline/snapshot.ts";
import type { ChildEnv } from "../src/process/child-env.ts";
import { createProcessRunner } from "../src/process/runner.ts";
import { createHarness, tempDir } from "./helpers.ts";

// These tests run the real git and tar binaries, as one user, against temporary repositories.

const searchPath = process.env.PATH ?? "";
const identity = {
  PATH: searchPath,
  GIT_AUTHOR_NAME: "Test",
  GIT_AUTHOR_EMAIL: "test@example.com",
  GIT_COMMITTER_NAME: "Test",
  GIT_COMMITTER_EMAIL: "test@example.com",
  GIT_CONFIG_GLOBAL: "/dev/null",
  GIT_CONFIG_NOSYSTEM: "1",
};

function git(cwd: string, ...args: string[]): string {
  const result = spawnSync("git", args, { cwd, env: identity, encoding: "utf8" });
  assert.equal(result.status, 0, result.stderr);
  return result.stdout.trim();
}

function commit(workspace: string, file: string, content: string): string {
  writeFileSync(join(workspace, file), content);
  git(workspace, "add", "-A");
  git(workspace, "commit", "--quiet", "-m", `change ${file}`);
  return git(workspace, "rev-parse", "HEAD");
}

const childEnv: ChildEnv = {
  plain: (_user, extra = {}) => ({ ...extra, PATH: searchPath, HOME: tempDir() }),
  dev: async () => ({ PATH: searchPath }),
  release: async () => ({ PATH: searchPath }),
  prodValues: async () => [],
};

type Workspace = { deps: PipelineDeps; workspace: string; first: string; root: string };

function createWorkspace(): Workspace {
  const root = tempDir();
  const paths = resolvePaths(join(root, "data"), join(root, "run"), join(root, "seed"));
  for (const directory of [paths.workspace, paths.builds, paths.state]) {
    mkdirSync(directory, { recursive: true });
  }
  git(paths.workspace, "init", "--quiet", "-b", "main");
  const first = commit(paths.workspace, "app.txt", "one\n");

  const runner = createProcessRunner({ userSwitch: "none", path: searchPath });
  const deps: PipelineDeps = { ...createHarness().deps, paths, runner, childEnv };
  return { deps, workspace: paths.workspace, first, root };
}

function runFor(deps: PipelineDeps, id: string): Run {
  return { deps, id, emit: () => undefined, log: { write: () => undefined } };
}

test("the snapshot exports exactly the commit of main, not the working tree", async () => {
  const { deps, workspace, first } = createWorkspace();

  const sha = await resolveMain(deps);
  assert.equal(sha, first);
  await assertCleanTree(deps);

  writeFileSync(join(workspace, "app.txt"), "uncommitted\n");
  await assert.rejects(assertCleanTree(deps), /uncommitted change/);

  await exportCommit(runFor(deps, sha));
  const build = join(deps.paths.builds, sha);
  assert.equal(readFileSync(join(build, "app.txt"), "utf8"), "one\n");
  assert.deepEqual(readdirSync(deps.paths.builds), [sha]);
});

test("a workspace without branch main fails the snapshot", async () => {
  const { deps, workspace } = createWorkspace();
  git(workspace, "branch", "-m", "main", "other");

  await assert.rejects(resolveMain(deps), /Branch main has no commit/);
});

test("the mirror imports a commit and diffs it against the previous release", async () => {
  const { deps, workspace, first } = createWorkspace();
  const second = commit(workspace, "app.txt", "one\ntwo\n");
  const mirror = createGitMirror({
    runner: deps.runner,
    childEnv,
    workspace,
    builds: deps.paths.builds,
    mirror: deps.paths.mirror,
    remote: null,
  });

  await mirror.importCommit(second);
  const fromRelease = await mirror.diff(first, second);
  const fromSeed = await mirror.diff(null, second);

  assert.match(fromRelease.text, /^\+two$/m);
  assert.equal(fromRelease.truncated, false);
  assert.match(fromSeed.text, /^\+two$/m);
  assert.deepEqual(readdirSync(deps.paths.builds), []);
  assert.equal(existsSync(`${deps.paths.mirror}.incoming.bundle`), false);
});

test("a commit that is not on main cannot be imported", async () => {
  const { deps, workspace } = createWorkspace();
  const mirror = createGitMirror({
    runner: deps.runner,
    childEnv,
    workspace,
    builds: deps.paths.builds,
    mirror: deps.paths.mirror,
    remote: null,
  });

  await assert.rejects(mirror.importCommit("f".repeat(40)), /not part of branch main/);
});

test("a released commit is pushed to the remote as branch main", async () => {
  const { deps, workspace, root } = createWorkspace();
  const remote = join(root, "remote.git");
  git(root, "init", "--quiet", "--bare", remote);
  const sha = commit(workspace, "app.txt", "released\n");
  const mirror = createGitMirror({
    runner: deps.runner,
    childEnv,
    workspace,
    builds: deps.paths.builds,
    mirror: deps.paths.mirror,
    remote: { url: remote, token: "ghp_secret" },
  });

  await mirror.importCommit(sha);
  const result = await mirror.push(sha);

  assert.equal(result.ok, true, result.output);
  assert.equal(git(remote, "rev-parse", "refs/heads/main"), sha);
});

test("a failed push reports the error without the token", async () => {
  const { deps, workspace, root } = createWorkspace();
  const sha = commit(workspace, "app.txt", "released\n");
  const mirror = createGitMirror({
    runner: deps.runner,
    childEnv,
    workspace,
    builds: deps.paths.builds,
    mirror: deps.paths.mirror,
    remote: { url: join(root, "ghp_secret-missing.git"), token: "ghp_secret" },
  });

  await mirror.importCommit(sha);
  const result = await mirror.push(sha);

  assert.equal(result.ok, false);
  assert.equal(result.output.includes("ghp_secret"), false);
});
