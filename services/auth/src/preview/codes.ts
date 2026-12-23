const CODE_LIFETIME_MS = 60_000;

export type CodeStore = {
  /** Returns a code that stands for the session until it is redeemed or a minute has passed. */
  issue(sessionId: string): string;
  /** The session of the code, or null when the code is unknown, used or too old. */
  redeem(code: string): string | null;
};

/**
 * One-time codes that carry an admin from the agent host to the preview host, which cannot read
 * the agent host's cookie. They live in memory: a restart only makes the browser ask for another.
 */
export function createCodeStore(now: () => number = Date.now): CodeStore {
  const codes = new Map<string, { sessionId: string; expiresAt: number }>();

  const dropExpired = () => {
    for (const [code, { expiresAt }] of codes) {
      if (expiresAt <= now()) {
        codes.delete(code);
      }
    }
  };

  return {
    issue(sessionId) {
      dropExpired();
      const code = crypto.randomUUID();
      codes.set(code, { sessionId, expiresAt: now() + CODE_LIFETIME_MS });
      return code;
    },
    redeem(code) {
      dropExpired();
      const entry = codes.get(code);
      codes.delete(code);
      return entry?.sessionId ?? null;
    },
  };
}
