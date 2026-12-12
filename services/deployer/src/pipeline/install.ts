import { buildDirectory, exec, type Run } from "./context.ts";

export async function installDependencies(run: Run): Promise<void> {
  const env = await run.deps.childEnv.dev();
  await exec(run, "install", {
    user: "agent",
    command: "bun",
    args: ["install", "--frozen-lockfile"],
    cwd: buildDirectory(run.deps.paths, run.id),
    env,
  });
}
