import { note, type Run, StepError } from "./context.ts";

const POLL_INTERVAL_MS = 1000;
const PROBE_TIMEOUT_MS = 3000;

export async function probeHealth(port: number): Promise<boolean> {
  try {
    const response = await fetch(`http://127.0.0.1:${port}/healthz`, {
      redirect: "manual",
      signal: AbortSignal.timeout(PROBE_TIMEOUT_MS),
    });
    await response.body?.cancel();
    return response.status === 200;
  } catch {
    return false;
  }
}

export async function waitHealthy(run: Run, port: number): Promise<void> {
  const { deps } = run;
  const deadline = deps.clock.now().getTime() + deps.healthTimeoutSeconds * 1000;

  for (;;) {
    run.signal?.throwIfAborted();
    if (deps.releases.restarts(run.id) > 0) {
      throw new StepError("health", "The release process exited while starting.");
    }
    const healthy = await deps.probe(port);
    if (healthy) {
      note(run, "health", "GET /healthz answered 200.");
      return;
    }
    if (deps.clock.now().getTime() >= deadline) {
      throw new StepError(
        "health",
        `GET /healthz did not answer 200 within ${deps.healthTimeoutSeconds} seconds.`,
      );
    }
    await deps.clock.sleep(POLL_INTERVAL_MS);
  }
}
