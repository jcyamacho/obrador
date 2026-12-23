/** Work was refused because too much of it already waits. */
export class QueueFullError extends Error {}

export type WorkQueue = {
  isFull(): boolean;
  /** Runs `work` once everything queued before it has ended. Rejects with `QueueFullError`. */
  run<T>(work: () => Promise<T>): Promise<T>;
};

/** Runs one piece of work at a time and holds at most `maxPending`, the running one included. */
export function createWorkQueue(maxPending: number): WorkQueue {
  let pending = 0;
  let last: Promise<unknown> = Promise.resolve();

  const isFull = () => pending >= maxPending;

  return {
    isFull,

    async run(work) {
      if (isFull()) {
        throw new QueueFullError();
      }

      pending += 1;
      const result = last.then(work).finally(() => {
        pending -= 1;
      });
      last = result.catch(() => undefined);
      return result;
    },
  };
}
