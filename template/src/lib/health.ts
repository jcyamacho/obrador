const defaultTimeoutMs = 2000;

async function answersInTime(check: () => Promise<unknown>, timeoutMs: number): Promise<boolean> {
  const { promise: deadline, reject } = Promise.withResolvers<never>();
  const timer = setTimeout(() => reject(new Error(`no answer within ${timeoutMs} ms`)), timeoutMs);

  try {
    await Promise.race([check(), deadline]);
    return true;
  } catch (error) {
    // The database driver's error (connection refused, wrong password) is the cause of the
    // query error, and it is the part that explains an unhealthy release in the logs.
    const origin = error instanceof Error && error.cause instanceof Error ? error.cause : error;
    const reason = origin instanceof Error ? origin.message : String(origin);
    console.error(`healthz: database check failed: ${reason}`);
    return false;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * The response of `GET /healthz`: 200 only when `checkDatabase` resolves in time, else 503. The
 * deployer and the proxy route traffic to a release based on this status.
 */
export async function healthResponse(
  checkDatabase: () => Promise<unknown>,
  timeoutMs = defaultTimeoutMs,
): Promise<Response> {
  const healthy = await answersInTime(checkDatabase, timeoutMs);
  const status = healthy ? 200 : 503;
  const body = { status: healthy ? "ok" : "unavailable" };

  return Response.json(body, { status, headers: { "cache-control": "no-store" } });
}
