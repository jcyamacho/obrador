import { buildArchive, buildDirectory, exec, type Run } from "./context.ts";

export async function buildApp(run: Run): Promise<void> {
  const { paths, childEnv } = run.deps;
  // The dev variables with NODE_ENV=production: with NODE_ENV=development Vite would emit a
  // development build.
  const env = await childEnv.dev({ NODE_ENV: "production" });
  const directory = buildDirectory(paths, run.id);

  await exec(run, "build", {
    user: "agent",
    command: "bun",
    args: ["run", "build"],
    cwd: directory,
    env,
  });
}

// Runs as `agent`, so the tree is read with the agent's permissions.
export async function archiveBuild(run: Run): Promise<void> {
  const { paths, childEnv } = run.deps;
  const directory = buildDirectory(paths, run.id);
  const archive = buildArchive(paths, run.id);

  await exec(run, "package", {
    user: "agent",
    command: "tar",
    args: ["--format=pax", "-cf", archive, "-C", directory, ".output", "drizzle"],
    cwd: directory,
    env: childEnv.plain("agent"),
  });
}

export async function removeBuild(run: Run): Promise<void> {
  const { paths, childEnv } = run.deps;
  const directory = buildDirectory(paths, run.id);
  const leftovers = [directory, buildArchive(paths, run.id), `${directory}.source.tar`];

  await run.deps.runner.run({
    user: "agent",
    command: "rm",
    args: ["-rf", "--", ...leftovers],
    cwd: paths.builds,
    env: childEnv.plain("agent"),
  });
}
