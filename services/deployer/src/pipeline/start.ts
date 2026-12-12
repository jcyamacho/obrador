import { freePorts } from "../process/releases.ts";
import { note, type Run, StepError } from "./context.ts";

export async function startRelease(run: Run): Promise<number> {
  const { releases, portInUse } = run.deps;
  const tracked = new Set(releases.ports().values());
  // The database file must exist with the shared group and mode before user `app` could
  // create it with its own.
  await run.deps.database.ensure();

  for (const port of freePorts(tracked)) {
    const busy = await portInUse(port);
    if (busy) continue;

    await releases.start(run.id, port);
    note(run, "start", `Started release ${run.id} as user app on port ${port}.`);
    return port;
  }
  throw new StepError("start", "No free port is left in 5000-5099.");
}
