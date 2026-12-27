/** A reserved place in the queue. */
export type Place = {
  /** Runs `work` once everything queued before it has ended. */
  run<T>(work: () => Promise<T>): Promise<T>;
  /** Gives the place back. Call it once, after the work has ended or will not start. */
  leave(): void;
};

export type WorkQueue = {
  /** A place for `owner`, or null when the queue, or the part that one owner can take, is full. */
  reserve(owner: string): Place | null;
};

export type QueueLimits = { maxPlaces: number; maxPlacesPerOwner: number };

/** Runs one piece of work at a time, for those who hold a place. */
export function createWorkQueue(limits: QueueLimits): WorkQueue {
  const owners: string[] = [];
  let last: Promise<unknown> = Promise.resolve();

  function run<T>(work: () => Promise<T>): Promise<T> {
    const result = last.then(work);
    last = result.catch(() => undefined);
    return result;
  }

  return {
    reserve(owner) {
      const held = owners.filter((other) => other === owner).length;
      if (owners.length >= limits.maxPlaces || held >= limits.maxPlacesPerOwner) {
        return null;
      }

      owners.push(owner);
      return {
        run,
        leave: () => {
          owners.splice(owners.indexOf(owner), 1);
        },
      };
    },
  };
}
