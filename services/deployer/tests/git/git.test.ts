import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "bun:test";
import { resolvePaths } from "@/config.ts";
import { createGitMirror, type GitMirror } from "@/git/mirror.ts";
import type { PipelineDeps, Run } from "@/pipeline/context.ts";
import { assertCleanTree, exportCommit, resolveMain } from "@/pipeline/snapshot.ts";
import { createSourceArchive } from "@/pipeline/source-archive.ts";
import type { ChildEnv } from "@/process/child-env.ts";
import { createProcessRunner } from "@/process/runner.ts";
import { createHarness, tempDir } from "../helpers.ts";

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

function createMirror(deps: PipelineDeps): GitMirror {
  return createGitMirror({
    runner: deps.runner,
    childEnv,
    workspace: deps.paths.workspace,
    builds: deps.paths.builds,
    mirror: deps.paths.mirror,
    remote: null,
  });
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

test("the archive of the code holds the commit of main, without ignored or uncommitted files", async () => {
  const { deps, workspace, root } = createWorkspace();
  commit(workspace, ".gitignore", "node_modules\n.env\n");
  mkdirSync(join(workspace, "node_modules"));
  writeFileSync(join(workspace, "node_modules", "library.js"), "library\n");
  writeFileSync(join(workspace, ".env"), "SECRET=value\n");
  writeFileSync(join(workspace, "draft.txt"), "uncommitted\n");
  writeFileSync(join(workspace, "app.txt"), "uncommitted\n");

  const { fileName, content } = await createSourceArchive(deps, "my-site");
  const leftOnDisk = readdirSync(deps.paths.builds);
  const file = join(root, fileName);
  await Bun.write(file, new Response(content));

  assert.deepEqual(leftOnDisk, []);
  const unpacked = join(root, "unpacked");
  const unzip = spawnSync("unzip", ["-q", file, "-d", unpacked], { encoding: "utf8" });
  assert.equal(unzip.status, 0, unzip.stderr);
  const folder = join(unpacked, fileName.replace(/\.zip$/, ""));
  assert.deepEqual(readdirSync(folder).sort(), [".gitignore", "app.txt"]);
  assert.equal(readFileSync(join(folder, "app.txt"), "utf8"), "one\n");
});

test("without branch main there is no archive of the code", async () => {
  const { deps, workspace } = createWorkspace();
  git(workspace, "branch", "-m", "main", "other");

  await assert.rejects(createSourceArchive(deps, "my-site"), /Branch main has no commit/);
});

test("the mirror imports a commit and diffs it against the previous release", async () => {
  const { deps, workspace, first } = createWorkspace();
  const second = commit(workspace, "app.txt", "one\ntwo\n");
  const mirror = createMirror(deps);

  await mirror.importCommit(second);
  const fromRelease = await mirror.diff(first, second);

  assert.equal(fromRelease.base, first);
  assert.match(fromRelease.text, /^\+two$/m);
  assert.doesNotMatch(fromRelease.text, /^\+one$/m);
  assert.equal(fromRelease.truncated, false);
  assert.deepEqual(readdirSync(deps.paths.builds), []);
  assert.equal(existsSync(`${deps.paths.mirror}.incoming.bundle`), false);
});

// Replaces the history of main with one commit that holds the same files, as a squash does.
function squashMain(workspace: string): string {
  git(workspace, "checkout", "--quiet", "--orphan", "squashed");
  git(workspace, "commit", "--quiet", "-m", "squashed");
  git(workspace, "branch", "-M", "squashed", "main");
  return git(workspace, "rev-parse", "HEAD");
}

test("releases that went live stay comparable after main is rewritten", async () => {
  const { deps, workspace, first } = createWorkspace();
  const mirror = createMirror(deps);
  await mirror.importSeed();
  const live = commit(workspace, "app.txt", "one\ntwo\n");
  await mirror.importCommit(live);
  commit(workspace, "app.txt", "one\ntwo\nthree\n");
  const squashed = squashMain(workspace);
  await mirror.importCommit(squashed);

  const fromLive = await mirror.diff(live, squashed);
  const fromSeed = await mirror.diff("seed", squashed);

  assert.equal(fromLive.base, live);
  assert.deepEqual(fromLive.text.match(/^\+\w+$/gm), ["+three"]);
  assert.equal(fromSeed.base, "seed");
  assert.deepEqual(fromSeed.text.match(/^\+\w+$/gm), ["+two", "+three"]);
  assert.equal(git(deps.paths.mirror, "rev-parse", "refs/obrador/seed"), first);
});

test("without the commit of the live release, a diff has no base and shows every file", async () => {
  const { deps, workspace } = createWorkspace();
  commit(workspace, "app.txt", "one\ntwo\n");
  const squashed = squashMain(workspace);
  const mirror = createMirror(deps);
  await mirror.importCommit(squashed);

  for (const live of ["seed", "f".repeat(40), null]) {
    const diff = await mirror.diff(live, squashed);
    assert.equal(diff.base, null);
    assert.deepEqual(diff.text.match(/^\+\w+$/gm), ["+one", "+two"]);
  }
});

test("a commit that is not on main cannot be imported", async () => {
  const { deps } = createWorkspace();
  const mirror = createMirror(deps);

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
