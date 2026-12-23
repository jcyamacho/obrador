import { PORT_RANGE } from "@/process/releases.ts";
import { buildDirectory, exec, type Run } from "./context.ts";

const VARIABLE_CHECK_TIMEOUT_MS = 2 * 60_000;

// Imports the app's src/env.ts as user `app` with the production variables, so a missing value
// stops the deploy before the build. The module is agent-written code, and its output goes to a
// log the agent can read: production values are redacted from it. Bun would otherwise read a
// `.env` committed in the build, which could supply a value that production does not have.
export async function checkProductionVariables(run: Run): Promise<void> {
  const env = await run.deps.childEnv.release(PORT_RANGE.first);
  const secrets = await run.deps.childEnv.prodValues();

  await exec(
    run,
    "env",
    {
      user: "app",
      command: "bun",
      args: ["--no-env-file", "-e", "await import('./src/env.ts')"],
      cwd: buildDirectory(run.deps.paths, run.id),
      env,
      timeoutMs: VARIABLE_CHECK_TIMEOUT_MS,
    },
    { secrets },
  );
}

export async function runQualityGate(run: Run): Promise<void> {
  const env = await run.deps.childEnv.dev();
  await exec(run, "check", {
    user: "agent",
    command: "bun",
    args: ["run", "check"],
    cwd: buildDirectory(run.deps.paths, run.id),
    env,
  });
}
