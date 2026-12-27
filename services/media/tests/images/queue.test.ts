import assert from "node:assert/strict";
import { test } from "bun:test";
import { createWorkQueue, type Place, type QueueLimits } from "@/images/queue.ts";

function reserve(limits: QueueLimits, owners: string[]): Place[] {
  const queue = createWorkQueue(limits);
  return owners.map((owner) => {
    const place = queue.reserve(owner);
    assert.ok(place !== null);
    return place;
  });
}

test("work runs one at a time, in order, and a failure does not stop the rest", async () => {
  const places = reserve({ maxPlaces: 3, maxPlacesPerOwner: 3 }, ["a", "b", "c"]);
  const events: string[] = [];
  const work = (name: string) => async () => {
    events.push(`${name} starts`);
    await Bun.sleep(1);
    events.push(`${name} ends`);
    if (name === "b") {
      throw new Error(name);
    }
    return name;
  };

  const names = ["a", "b", "c"];
  const results = await Promise.allSettled(
    places.map((place, index) => place.run(work(names[index] ?? ""))),
  );

  assert.deepEqual(
    results.map((result) => result.status),
    ["fulfilled", "rejected", "fulfilled"],
  );
  assert.deepEqual(events, ["a starts", "a ends", "b starts", "b ends", "c starts", "c ends"]);
});

test("places are limited in total and for each owner, until one is given back", () => {
  const queue = createWorkQueue({ maxPlaces: 3, maxPlacesPerOwner: 2 });

  const first = queue.reserve("ann");
  assert.ok(first !== null);
  assert.ok(queue.reserve("ann") !== null);
  assert.equal(queue.reserve("ann"), null);
  assert.ok(queue.reserve("ben") !== null);
  assert.equal(queue.reserve("ben"), null);

  first.leave();
  assert.ok(queue.reserve("ann") !== null);
});
