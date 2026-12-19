import assert from "node:assert/strict";
import { test } from "bun:test";
import { createPreviewGate, type PreviewGate } from "@/process/preview-gate.ts";
import { type FakeNetwork, fakeNetwork, pause, until } from "../fake-network.ts";

type Setup = { gate: PreviewGate; network: FakeNetwork; wakes: number[]; sleeps: number[] };

// `startDelayMs` after the first wake the target starts to accept connections, as a dev server
// that needs time before it listens.
async function setup(options: {
  idleMs?: number;
  startDelayMs?: number;
  startTimeoutMs?: number;
  maxConnections?: number;
}): Promise<Setup> {
  const network = fakeNetwork();
  const wakes: number[] = [];
  const sleeps: number[] = [];

  const gate = createPreviewGate({
    transport: network.transport,
    idleMs: options.idleMs ?? 60_000,
    startTimeoutMs: options.startTimeoutMs ?? 2000,
    retryMs: 10,
    ...(options.maxConnections === undefined ? {} : { maxConnections: options.maxConnections }),
    wake() {
      wakes.push(1);
      if (options.startDelayMs !== undefined) setTimeout(network.startTarget, options.startDelayMs);
    },
    sleep() {
      sleeps.push(1);
    },
  });
  await gate.open();

  return { gate, network, wakes, sleeps };
}

test("a first connection wakes the target, and bytes pass in both directions once it listens", async () => {
  const { gate, network, wakes } = await setup({ startDelayMs: 80 });

  const client = network.connect();
  client.write("sent before the target listens");

  assert.equal(await client.next(), "sent before the target listens");
  assert.equal(wakes.length, 1);

  client.write("again");
  assert.equal(await client.next(), "again");
  await gate.close();
});

test("the target is put to sleep only after the idle time with no open connection", async () => {
  const { gate, network, sleeps } = await setup({ idleMs: 40, startDelayMs: 0 });

  const client = network.connect();
  client.write("x");
  await client.next();
  await pause(120);
  assert.equal(sleeps.length, 0, "an open connection keeps the target awake");

  client.close();
  await until(() => gate.connections() === 0);
  assert.equal(sleeps.length, 0, "the idle time has not passed yet");
  await until(() => sleeps.length === 1);
  await gate.close();
});

test("a connection that arrives during the idle time cancels the sleep", async () => {
  const { gate, network, sleeps } = await setup({ idleMs: 80, startDelayMs: 0 });

  const first = network.connect();
  first.write("x");
  await first.next();
  first.close();
  await until(() => gate.connections() === 0);

  const second = network.connect();
  second.write("y");
  await second.next();
  await pause(200);

  assert.equal(sleeps.length, 0);
  await gate.close();
});

test("connections over the limit are closed without reaching the target", async () => {
  const { gate, network } = await setup({ maxConnections: 1, startDelayMs: 0 });

  const allowed = network.connect();
  allowed.write("x");
  await allowed.next();

  const refused = network.connect();
  assert.equal(await refused.next(), null);
  assert.equal(gate.connections(), 1);
  assert.equal(network.targetConnections(), 1);
  await gate.close();
});

test("a connection is dropped when the target does not listen in time", async () => {
  const { gate, network } = await setup({ startTimeoutMs: 60 });

  const client = network.connect();

  assert.equal(await client.next(), null);
  await until(() => gate.connections() === 0);
  await gate.close();
});

test("a client is disconnected when the target closes its connection", async () => {
  const { gate, network } = await setup({ startDelayMs: 0 });

  const client = network.connect();
  client.write("x");
  await client.next();
  network.stopTarget();

  assert.equal(await client.next(), null);
  await gate.close();
});

test("closing the gate disconnects its clients and refuses new ones", async () => {
  const { gate, network, sleeps } = await setup({ idleMs: 20, startDelayMs: 0 });

  const client = network.connect();
  client.write("x");
  await client.next();
  await gate.close();

  assert.equal(await client.next(), null);
  assert.equal(await network.connect().next(), null);
  await pause(60);
  assert.equal(sleeps.length, 0, "a closed gate asks for no sleep");
});
