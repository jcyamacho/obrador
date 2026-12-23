import assert from "node:assert/strict";
import { Readable } from "node:stream";
import { test } from "bun:test";
import { basicAuthHeader, pushEnvironment } from "@/git/mirror.ts";
import { freePorts, pickPort } from "@/process/releases.ts";
import {
  type CommandSpec,
  createProcessRunner,
  type ProcessHandle,
  type ProcessRunner,
  sudoArguments,
  sudoKillArguments,
} from "@/process/runner.ts";
import { backoffDelay, createSupervisor } from "@/process/supervisor.ts";

test("a command for another user is wrapped in the contract's sudo call", () => {
  const args = sudoArguments({ user: "app", command: "bun", args: [".output/server/index.mjs"] });

  assert.deepEqual(args, [
    "-n",
    "-E",
    "-u",
    "app",
    "--",
    "setsid",
    "sh",
    "-c",
    'echo "$$"; exec "$@"',
    "sh",
    "bun",
    ".output/server/index.mjs",
  ]);
});

test("arguments reach the command as separate words, whatever they contain", () => {
  const hostile = ["a b", "; rm -rf /", "$(id)", "`id`", "--flag"];

  const args = sudoArguments({ user: "agent", command: "echo", args: hostile });

  assert.deepEqual(args.slice(-hostile.length), hostile);
});

test("a process group is stopped through sudo as its own user", () => {
  assert.deepEqual(sudoKillArguments("app", "TERM", 4321), [
    "-n",
    "-u",
    "app",
    "--",
    "kill",
    "-TERM",
    "--",
    "-4321",
  ]);
});

test("without user switching a command runs directly with only the given environment", async () => {
  const runner = createProcessRunner({ userSwitch: "none", path: process.env.PATH ?? "" });
  const script = "process.stdout.write(JSON.stringify(process.env))";

  const result = await runner.run({
    user: "app",
    command: process.execPath,
    args: ["-e", script],
    cwd: process.cwd(),
    env: { ONLY: "this" },
  });

  assert.equal(result.code, 0);
  const seen = JSON.parse(result.output);
  assert.equal(seen.ONLY, "this");
  assert.equal(seen.HOME, undefined);
  assert.equal(seen.PATH, undefined);
});

test("a failing command reports its exit code and its output", async () => {
  const runner = createProcessRunner({ userSwitch: "none", path: process.env.PATH ?? "" });

  const result = await runner.run({
    user: "agent",
    command: process.execPath,
    args: ["-e", "console.error('nope'); process.exit(3)"],
    cwd: process.cwd(),
    env: {},
  });

  assert.equal(result.code, 3);
  assert.match(result.output, /nope/);
});

test("the first free port of 5000-5099 that no release holds is picked", () => {
  assert.equal(pickPort(new Set()), 5000);
  assert.equal(pickPort(new Set([5000, 5001, 5003])), 5002);
  assert.equal(freePorts(new Set()).length, 100);
  assert.equal(freePorts(new Set()).at(-1), 5099);

  const all = new Set(Array.from({ length: 100 }, (_, index) => 5000 + index));
  assert.equal(pickPort(all), null);
});

test("restart delays double and stop growing at 30 seconds", () => {
  const delays = [0, 1, 2, 3, 4, 5, 6, 20].map(backoffDelay);

  assert.deepEqual(delays, [1000, 2000, 4000, 8000, 16000, 30000, 30000, 30000]);
});

test("a supervised process that exits is started again after a growing delay", async () => {
  const sleeps: number[] = [];
  let starts = 0;
  let stopSupervisor: () => void = () => undefined;
  const finished = new Promise<void>((resolve) => {
    stopSupervisor = resolve;
  });

  const runner: ProcessRunner = {
    async start(): Promise<ProcessHandle> {
      starts += 1;
      return {
        pid: 100 + starts,
        exited: Promise.resolve({ code: 1, signal: null }),
        stop: async () => undefined,
      };
    },
    run: async () => ({ code: 0, signal: null, output: "", stdout: "" }),
    stopAllOf: async () => undefined,
    hasProcessesOf: async () => false,
  };
  const spec: CommandSpec = { user: "app", command: "bun", args: ["server"], cwd: "/", env: {} };
  const supervisor = createSupervisor({
    name: "release",
    runner,
    phases: async () => [spec],
    log: { write: () => undefined },
    clock: {
      now: () => 0,
      sleep: async (ms) => {
        sleeps.push(ms);
        if (sleeps.length === 3) stopSupervisor();
      },
    },
  });

  supervisor.start();
  await finished;
  await supervisor.stop();

  assert.deepEqual(sleeps.slice(0, 3), [1000, 2000, 4000]);
  assert.ok(starts >= 3);
  assert.ok(supervisor.status().restarts >= 3);
  assert.match(supervisor.status().lastExit ?? "", /exited with code 1/);
});

test("the git remote URL and token travel in the environment", () => {
  const env = pushEnvironment("https://github.com/acme/app.git", "ghp_secret");

  assert.deepEqual(env, {
    GIT_CONFIG_COUNT: "2",
    GIT_CONFIG_KEY_0: "remote.obrador.url",
    GIT_CONFIG_VALUE_0: "https://github.com/acme/app.git",
    GIT_CONFIG_KEY_1: "http.extraHeader",
    GIT_CONFIG_VALUE_1: basicAuthHeader("ghp_secret"),
  });
  assert.equal(env.GIT_CONFIG_VALUE_1?.includes("ghp_secret"), false);
});

test("a token is not sent to a remote that is not HTTP", () => {
  const env = pushEnvironment("git@github.com:acme/app.git", "ghp_secret");

  assert.equal(env.GIT_CONFIG_COUNT, "1");
  assert.equal(JSON.stringify(env).includes("Authorization"), false);
});

function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

// On Linux, a killed process whose parent is gone still counts as existing until the system
// collects it.
async function endsSoon(pid: number): Promise<boolean> {
  for (let waited = 0; isAlive(pid) && waited < 2000; waited += 10) {
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  return !isAlive(pid);
}

test("stopping a process also stops the processes it started", async () => {
  const runner = createProcessRunner({ userSwitch: "none", path: process.env.PATH ?? "" });
  let output = "";
  const handle = await runner.start({
    user: "app",
    command: "sh",
    args: ["-c", "sleep 60 & echo child=$!; wait"],
    cwd: process.cwd(),
    env: { PATH: process.env.PATH ?? "" },
    onOutput: (chunk) => {
      output += chunk;
    },
  });
  while (!output.includes("\n")) await new Promise((resolve) => setTimeout(resolve, 10));
  const grandchild = Number(/child=([0-9]+)/.exec(output)?.[1]);
  assert.equal(isAlive(handle.pid), true);
  assert.equal(isAlive(grandchild), true);

  await handle.stop("TERM");
  const exit = await handle.exited;

  assert.equal(exit.signal, "SIGTERM");
  assert.equal(await endsSoon(grandchild), true);
});

test("input is piped to a command and its output is read back", async () => {
  const runner = createProcessRunner({ userSwitch: "none", path: process.env.PATH ?? "" });

  const result = await runner.run({
    user: "obrador",
    command: "tr",
    args: ["a-z", "A-Z"],
    cwd: process.cwd(),
    env: { PATH: process.env.PATH ?? "" },
    stdin: Readable.from(["piped ", "input\n"]),
  });

  assert.equal(result.code, 0);
  assert.equal(result.stdout, "PIPED INPUT\n");
});

test("a command over its time limit is killed with its children, even if they ignore TERM", async () => {
  const runner = createProcessRunner({ userSwitch: "none", path: process.env.PATH ?? "" });
  let output = "";

  const run = runner.run({
    user: "agent",
    command: "/bin/sh",
    args: ["-c", 'trap "" TERM; sleep 60 & echo $!; wait; sleep 60'],
    cwd: process.cwd(),
    env: { PATH: process.env.PATH ?? "" },
    timeoutMs: 300,
    onOutput: (chunk) => {
      output += chunk;
    },
  });

  await assert.rejects(run, /was stopped because it ran for more than/);
  const child = Number(output.trim());
  assert.ok(child > 1);
  assert.equal(await endsSoon(child), true);
}, 15_000);

test("an aborted signal stops the command and gives its reason", async () => {
  const runner = createProcessRunner({ userSwitch: "none", path: process.env.PATH ?? "" });
  const controller = new AbortController();

  const run = runner.run({
    user: "agent",
    command: "/bin/sh",
    args: ["-c", "sleep 60"],
    cwd: process.cwd(),
    env: { PATH: process.env.PATH ?? "" },
    signal: controller.signal,
  });
  setTimeout(() => controller.abort(new Error("Cancelled by admin.")), 100);

  await assert.rejects(run, /^Error: Cancelled by admin\.$/);
});

test("a background process that keeps the output open does not hold the command", async () => {
  const runner = createProcessRunner({ userSwitch: "none", path: process.env.PATH ?? "" });
  const startedAt = Date.now();

  const result = await runner.run({
    user: "agent",
    command: "/bin/sh",
    args: ["-c", "sleep 8 & echo done"],
    cwd: process.cwd(),
    env: { PATH: process.env.PATH ?? "" },
  });

  assert.equal(result.code, 0);
  assert.equal(result.output, "done\n");
  assert.ok(Date.now() - startedAt < 6000);
}, 15_000);
