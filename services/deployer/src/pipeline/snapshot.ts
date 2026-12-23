import { isCommitSha } from "@/release-id.ts";
import { buildDirectory, exec, type PipelineDeps, type Run, StepError } from "./context.ts";

// Every command here runs as `agent` inside the agent's own repository. Its output is untrusted.

export async function resolveMain(deps: PipelineDeps, signal?: AbortSignal): Promise<string> {
  const result = await deps.runner.run({
    user: "agent",
    command: "git",
    args: ["rev-parse", "--verify", "--quiet", "refs/heads/main^{commit}"],
    cwd: deps.paths.workspace,
    env: deps.childEnv.plain("agent"),
    signal,
  });

  const sha = result.stdout.trim();
  if (result.code !== 0 || !isCommitSha(sha)) {
    throw new StepError("snapshot", "Branch main has no commit in /data/workspace.");
  }
  return sha;
}

export async function assertCleanTree(deps: PipelineDeps, signal?: AbortSignal): Promise<void> {
  const result = await deps.runner.run({
    user: "agent",
    command: "git",
    args: ["status", "--porcelain"],
    cwd: deps.paths.workspace,
    env: deps.childEnv.plain("agent"),
    signal,
  });

  if (result.code !== 0) throw new StepError("snapshot", "git status failed in /data/workspace.");
  const changed = result.stdout.split("\n").filter((line) => line.trim() !== "");
  if (changed.length > 0) {
    const sample = changed.slice(0, 10).join("\n");
    throw new StepError(
      "snapshot",
      `The workspace has ${changed.length} uncommitted change(s). Only committed work is deployed.\n${sample}`,
    );
  }
}

export async function exportCommit(run: Run): Promise<void> {
  const { paths, childEnv } = run.deps;
  const directory = buildDirectory(paths, run.id);
  const archive = `${directory}.source.tar`;
  const env = childEnv.plain("agent");
  const agent = (command: string, args: string[]) =>
    exec(run, "snapshot", { user: "agent", command, args, cwd: paths.workspace, env });

  await agent("rm", ["-rf", "--", directory, archive]);
  await agent("mkdir", ["-p", "--", directory]);
  await agent("git", ["archive", "--format=tar", `--output=${archive}`, run.id]);
  await agent("tar", ["-xf", archive, "-C", directory]);
  await agent("rm", ["-f", "--", archive]);
}
