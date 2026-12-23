import assert from "node:assert/strict";
import { test } from "bun:test";
import { createWorkQueue, QueueFullError } from "@/images/queue.ts";

test("work runs one at a time, in order, and a failure does not stop the rest", async () => {
  const queue = createWorkQueue(3);
  const events: string[] = [];
  const work =
    (name: string, fails = false) =>
    async () => {
      events.push(`${name} starts`);
      await Bun.sleep(1);
      events.push(`${name} ends`);
      if (fails) {
        throw new Error(name);
      }
      return name;
    };

  const results = await Promise.allSettled([
    queue.run(work("a")),
    queue.run(work("b", true)),
    queue.run(work("c")),
  ]);

  assert.deepEqual(
    results.map((result) => result.status),
    ["fulfilled", "rejected", "fulfilled"],
  );
  assert.deepEqual(events, ["a starts", "a ends", "b starts", "b ends", "c starts", "c ends"]);
});

test("work beyond the limit is refused until earlier work ends", async () => {
  const queue = createWorkQueue(1);
  const gate = Promise.withResolvers<void>();
  const first = queue.run(() => gate.promise);

  assert.equal(queue.isFull(), true);
  await assert.rejects(
    queue.run(async () => undefined),
    QueueFullError,
  );

  gate.resolve();
  await first;
  assert.equal(await queue.run(async () => "done"), "done");
});
