import assert from "node:assert/strict";
import { join } from "node:path";
import { test } from "bun:test";
import { createPreview, type Preview } from "@/process/preview.ts";
import type { GateTransport } from "@/process/preview-gate.ts";
import type { CommandSpec, ExitInfo, ProcessHandle, ProcessRunner } from "@/process/runner.ts";
import { type FakeNetwork, fakeNetwork, until } from "../fake-network.ts";
import { fakeChildEnv, tempDir } from "../helpers.ts";

type Setup = {
  preview: Preview;
  network: FakeNetwork;
  // The `dev` commands that were started, in order.
  devStarts: CommandSpec[];
  logLines: string[];
};

function isDev(spec: CommandSpec): boolean {
  return spec.args.includes("dev");
}

// The dev server is the fake network's target: it accepts connections while its process runs.
// Every other phase exits at once with 0.
function setup(options: {
  idleMs: number;
  transport?: (inner: GateTransport) => GateTransport;
}): Setup {
  const network = fakeNetwork();
  const devStarts: CommandSpec[] = [];
  const logLines: string[] = [];

  const runner: ProcessRunner = {
    async start(spec): Promise<ProcessHandle> {
      if (!isDev(spec)) {
        return {
          pid: 1,
          exited: Promise.resolve({ code: 0, signal: null }),
          stop: async () => undefined,
        };
      }

      devStarts.push(spec);
      network.startTarget();
      let exit: (info: ExitInfo) => void = () => undefined;
      const exited = new Promise<ExitInfo>((resolve) => {
        exit = resolve;
      });
      return {
        pid: 2,
        exited,
        async stop() {
          network.stopTarget();
          exit({ code: null, signal: "SIGTERM" });
        },
      };
    },
    run: async () => ({ code: 0, signal: null, output: "", stdout: "" }),
    stopAllOf: async () => undefined,
    hasProcessesOf: async () => false,
  };

  const preview = createPreview({
    enabled: true,
    idleMs: options.idleMs,
    runner,
    workspace: tempDir(),
    lockHashFile: join(tempDir(), "lockfile.sha256"),
    childEnv: fakeChildEnv,
    log: { write: (text) => void logLines.push(text) },
    clock: { now: () => Date.now(), sleep: async () => undefined },
    transport: (options.transport ?? ((inner) => inner))(network.transport),
  });

  return { preview, network, devStarts, logLines };
}

function portOf(spec: CommandSpec | undefined): string | undefined {
  return spec?.args[spec.args.indexOf("--port") + 1];
}

test("on demand, the dev server starts with the first connection, behind the preview port", async () => {
  const { preview, network, devStarts } = setup({ idleMs: 60_000 });

  preview.start();
  await until(() => preview.status().state === "sleeping");
  assert.equal(devStarts.length, 0);

  const client = network.connect();
  client.write("hello");

  assert.equal(await client.next(), "hello");
  assert.equal(preview.status().state, "running");
  assert.equal(portOf(devStarts[0]), "5174");
  await preview.stop();
});

test("the preview sleeps again once no connection has been open for the idle time", async () => {
  const { preview, network, devStarts } = setup({ idleMs: 30 });
  preview.start();

  const client = network.connect();
  client.write("x");
  await client.next();
  client.close();

  await until(() => preview.status().state === "sleeping");
  assert.equal(network.targetConnections(), 0);

  const again = network.connect();
  again.write("y");
  assert.equal(await again.next(), "y");
  assert.equal(devStarts.length, 2);
  await preview.stop();
});

test("a restart leaves a sleeping preview asleep and restarts a running one", async () => {
  const { preview, network, devStarts } = setup({ idleMs: 60_000 });
  preview.start();
  await until(() => preview.status().state === "sleeping");

  await preview.restart();
  assert.equal(preview.status().state, "sleeping");
  assert.equal(devStarts.length, 0);

  const client = network.connect();
  client.write("x");
  await client.next();
  await preview.restart();

  await until(() => devStarts.length === 2);
  assert.equal(await client.next(), null, "the restart disconnects the open client");
  await preview.stop();
});

test("a stopped preview is not reported as sleeping and refuses connections", async () => {
  const { preview, network } = setup({ idleMs: 60_000 });
  preview.start();
  await until(() => preview.status().state === "sleeping");

  await preview.stop();

  assert.equal(preview.status().state, "stopped");
  assert.equal(await network.connect().next(), null);
});

test("with an idle time of 0 the dev server runs from the start on the preview port", async () => {
  const { preview, devStarts } = setup({ idleMs: 0 });

  preview.start();
  await until(() => devStarts.length === 1);

  assert.equal(portOf(devStarts[0]), "5173");
  assert.equal(preview.status().state, "running");
  await preview.stop();
});

test("a busy preview port is reported once and retried until the gate listens", async () => {
  let failures = 3;
  const { preview, network, logLines } = setup({
    idleMs: 60_000,
    transport: (inner) => ({
      ...inner,
      async listen(accept) {
        if (failures > 0) {
          failures -= 1;
          throw new Error("listen EADDRINUSE");
        }
        return inner.listen(accept);
      },
    }),
  });

  preview.start();
  await until(() => failures === 0);
  const client = network.connect();
  client.write("x");

  assert.equal(await client.next(), "x");
  assert.equal(logLines.filter((line) => line.includes("cannot listen")).length, 1);
  await preview.stop();
});
