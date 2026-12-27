import { existsSync } from "node:fs";
import { rm } from "node:fs/promises";
import { join } from "node:path";
import { copyUntrustedFile } from "@/files.ts";
import { redact } from "@/logs.ts";
import type { ChildEnv } from "@/process/child-env.ts";
import type { CommandResult, ProcessRunner, RunSpec } from "@/process/runner.ts";
import { isCommitSha, parseReleaseId, SEED_RELEASE_ID } from "@/release-id.ts";

const MAX_BUNDLE_BYTES = 2 * 1024 ** 3;
const MAX_DIFF_CHARS = 2 * 1024 * 1024;
const REMOTE_NAME = "obrador";
const PUSH_TIMEOUT_MS = 10 * 60_000;
// Where the mirror puts branch main of the last bundle. The next import moves it.
const INCOMING_REF = "refs/heads/incoming";
// The object id that git gives to a tree without files. Every repository knows it.
const EMPTY_TREE = "4b825dc642cb6eb9a060e54bf8d69288fbee4904";

// `base` is the release that the commit was compared with. It is null when there was none to
// compare with, and then the text shows every file of the commit.
export type Diff = { base: string | null; text: string; truncated: boolean };
export type PushResult = { ok: boolean; output: string };

// A bare repository owned by the deployer. The workspace repository belongs to the agent, and git
// run there obeys its hooks and config, so the deployer never runs git in it as `obrador` and
// never hands it the remote token. Commits come in as a bundle, which is inert data.
export interface GitMirror {
  importCommit(sha: string): Promise<void>;
  // Keeps the first commit of main as the code of the seed release. True only on a new
  // installation, before anyone could rewrite the history.
  importSeed(): Promise<void>;
  // Diff from the release `base` to the commit `sha`. A base that the mirror does not have is not
  // replaced by another commit, because the diff would then hide changes from the reader.
  diff(base: string | null, sha: string): Promise<Diff>;
  push(sha: string): Promise<PushResult>;
}

export type MirrorOptions = {
  runner: ProcessRunner;
  childEnv: ChildEnv;
  workspace: string;
  builds: string;
  mirror: string;
  remote: { url: string; token: string | undefined } | null;
};

export function basicAuthHeader(token: string): string {
  const credentials = Buffer.from(`x-access-token:${token}`).toString("base64");
  return `Authorization: Basic ${credentials}`;
}

// git reads these like `-c` options. The URL and the token stay out of the argument list.
export function pushEnvironment(url: string, token: string | undefined): Record<string, string> {
  const entries: Array<[string, string]> = [[`remote.${REMOTE_NAME}.url`, url]];
  const overHttp = /^https?:\/\//i.test(url);
  if (token !== undefined && overHttp) entries.push(["http.extraHeader", basicAuthHeader(token)]);

  const variables: Record<string, string> = { GIT_CONFIG_COUNT: String(entries.length) };
  entries.forEach(([key, value], index) => {
    variables[`GIT_CONFIG_KEY_${index}`] = key;
    variables[`GIT_CONFIG_VALUE_${index}`] = value;
  });
  return variables;
}

function userInfoOf(url: string): string[] {
  if (!URL.canParse(url)) return [];
  const parsed = new URL(url);
  return [decodeURIComponent(parsed.password), parsed.password].filter((part) => part !== "");
}

function releaseRef(release: string): string {
  return `refs/obrador/${release}`;
}

// A release id is its commit, except for the seed release.
function revisionOf(release: string): string {
  return isCommitSha(release) ? release : releaseRef(release);
}

export function createGitMirror(options: MirrorOptions): GitMirror {
  const isolation = {
    GIT_CONFIG_NOSYSTEM: "1",
    GIT_CONFIG_GLOBAL: "/dev/null",
    GIT_TERMINAL_PROMPT: "0",
  };
  const obradorEnv = options.childEnv.plain("obrador", isolation);
  const agentEnv = options.childEnv.plain("agent");

  type MirrorCommand = Pick<RunSpec, "onStdout" | "timeoutMs">;

  function inMirror(args: string[], env = obradorEnv, more: MirrorCommand = {}) {
    return options.runner.run({
      user: "obrador",
      command: "git",
      args: ["-C", options.mirror, ...args],
      cwd: join(options.mirror, ".."),
      env,
      ...more,
    });
  }

  function asAgent(command: string, args: string[]): Promise<CommandResult> {
    return options.runner.run({
      user: "agent",
      command,
      args,
      cwd: options.workspace,
      env: agentEnv,
    });
  }

  function expectSuccess(result: CommandResult, action: string): void {
    if (result.code === 0) return;
    throw new Error(`${action} failed: ${result.output.trim().slice(-1000)}`);
  }

  async function ensureMirror(): Promise<void> {
    if (existsSync(options.mirror)) return;
    const result = await options.runner.run({
      user: "obrador",
      command: "git",
      args: ["init", "--bare", "--quiet", options.mirror],
      cwd: join(options.mirror, ".."),
      env: obradorEnv,
    });
    expectSuccess(result, "Creating the deployer's git mirror");
  }

  async function hasCommit(revision: string): Promise<boolean> {
    const result = await inMirror(["cat-file", "-e", `${revision}^{commit}`]);
    return result.code === 0;
  }

  async function fetchMain(release: string): Promise<void> {
    const bundle = join(options.builds, `${release}.bundle`);
    const incoming = `${options.mirror}.incoming.bundle`;
    await ensureMirror();

    const created = await asAgent("git", ["bundle", "create", bundle, "refs/heads/main"]);
    expectSuccess(created, "Bundling branch main");

    try {
      await copyUntrustedFile(bundle, incoming, MAX_BUNDLE_BYTES);
      const fetched = await inMirror([
        "fetch",
        "--quiet",
        "--no-tags",
        "--force",
        incoming,
        `refs/heads/main:${INCOMING_REF}`,
      ]);
      expectSuccess(fetched, "Importing the bundle");
    } finally {
      await rm(incoming, { force: true });
      await asAgent("rm", ["-f", "--", bundle]);
    }
  }

  // A ref of its own keeps the commit even if main is rewritten later.
  async function keep(release: string, sha: string): Promise<void> {
    const kept = await inMirror(["update-ref", releaseRef(release), sha]);
    expectSuccess(kept, "Recording the commit");
  }

  return {
    async importCommit(rawSha) {
      const sha = parseReleaseId(rawSha);
      await fetchMain(sha);

      const present = await hasCommit(sha);
      if (!present) throw new Error(`Commit ${sha} is not part of branch main.`);
      await keep(sha, sha);
    },

    async importSeed() {
      await fetchMain(SEED_RELEASE_ID);

      const roots = await inMirror(["rev-list", "--max-parents=0", INCOMING_REF]);
      const first = roots.stdout.trim().split("\n").at(-1);
      if (!isCommitSha(first)) throw new Error("Branch main has no first commit.");
      await keep(SEED_RELEASE_ID, first);
    },

    async diff(rawBase, rawSha) {
      const sha = parseReleaseId(rawSha);
      const wanted = rawBase === null ? null : parseReleaseId(rawBase);
      const base = wanted !== null && (await hasCommit(revisionOf(wanted))) ? wanted : null;
      const from = base === null ? EMPTY_TREE : revisionOf(base);

      const chunks: string[] = [];
      let length = 0;
      const collect = (chunk: string) => {
        if (length < MAX_DIFF_CHARS) chunks.push(chunk);
        length += chunk.length;
      };

      const result = await inMirror(
        ["diff", "--no-color", "--no-ext-diff", "--no-textconv", "--stat", "--patch", from, sha],
        obradorEnv,
        { onStdout: collect },
      );
      if (result.code !== 0) throw new Error(`git diff failed with code ${result.code}.`);

      const text = chunks.join("").slice(0, MAX_DIFF_CHARS);
      return { base, text, truncated: length > MAX_DIFF_CHARS };
    },

    async push(rawSha) {
      if (options.remote === null) return { ok: true, output: "" };
      const sha = parseReleaseId(rawSha);
      const { url, token } = options.remote;

      const env = { ...pushEnvironment(url, token), ...obradorEnv };
      const result = await inMirror(["push", REMOTE_NAME, `${sha}:refs/heads/main`], env, {
        timeoutMs: PUSH_TIMEOUT_MS,
      });
      const secrets = [
        ...(token === undefined ? [] : [token, basicAuthHeader(token)]),
        ...userInfoOf(url),
      ];
      return { ok: result.code === 0, output: redact(result.output, secrets) };
    },
  };
}
