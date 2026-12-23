import { type ChildProcess, spawn } from "node:child_process";
import type { Readable } from "node:stream";

export type UnixUser = "obrador" | "agent" | "app";

export type CommandSpec = {
  user: UnixUser;
  command: string;
  args: readonly string[];
  cwd: string;
  // The complete environment of the child. Nothing is inherited from the deployer.
  env: Readonly<Record<string, string>>;
  stdin?: Readable;
  // Receives stdout and stderr as they arrive.
  onOutput?: (chunk: string) => void;
  // Receives stdout only, for callers that parse it.
  onStdout?: (chunk: string) => void;
};

export type RunSpec = CommandSpec & {
  // How long the command may take. It is stopped after that.
  timeoutMs?: number;
  // Stops the command when it aborts.
  signal?: AbortSignal | undefined;
};

export type ExitInfo = { code: number | null; signal: NodeJS.Signals | null };

export type ProcessHandle = {
  pid: number;
  exited: Promise<ExitInfo>;
  stop(signal?: "TERM" | "KILL"): Promise<void>;
};

// `output` is stdout and stderr together, for logs. `stdout` is what a caller may parse.
export type CommandResult = ExitInfo & { output: string; stdout: string };

export interface ProcessRunner {
  start(spec: CommandSpec): Promise<ProcessHandle>;
  // Rejects when the command had to be stopped. Every command has a time limit, because a deploy
  // that waits for one holds the lock that a rollback needs.
  run(spec: RunSpec): Promise<CommandResult>;
  // Signals every process of a user: KILL unless another signal is given. Used at boot to clear
  // leftover releases, and to stop the agent.
  stopAllOf(user: "app" | "agent", signal?: "TERM" | "KILL"): Promise<void>;
  // True while at least one process of the user is alive.
  hasProcessesOf(user: "agent"): Promise<boolean>;
}

const MAX_CAPTURED_OUTPUT = 1024 * 1024;
const MINUTE_MS = 60_000;
const DEFAULT_TIMEOUT_MS = 30 * MINUTE_MS;

// Time that a command gets to end after TERM, before KILL.
const STOP_GRACE_MS = 5000;

// Time for the last output to arrive after a command exits.
const OUTPUT_GRACE_MS = 2000;

// `sh` prints its own PID, which setsid has made the process group id, then becomes the command.
const PRINT_PID_THEN_EXEC = 'echo "$$"; exec "$@"';

export function sudoArguments(spec: Pick<CommandSpec, "user" | "command" | "args">): string[] {
  return [
    "-n",
    "-E",
    "-u",
    spec.user,
    "--",
    "setsid",
    "sh",
    "-c",
    PRINT_PID_THEN_EXEC,
    "sh",
    spec.command,
    ...spec.args,
  ];
}

export function sudoKillArguments(user: UnixUser, signal: "TERM" | "KILL", pgid: number): string[] {
  return ["-n", "-u", user, "--", "kill", `-${signal}`, "--", `-${pgid}`];
}

// Never rejects: a spawn error is reported by the start promise, and here it reads as an exit
// without a code. "close" comes after all the output, but a background process that inherited the
// output keeps it open for as long as it runs, so the wait for it is short.
function exitOf(child: ChildProcess): Promise<ExitInfo> {
  return new Promise((resolve) => {
    let grace: NodeJS.Timeout | undefined;
    child.once("error", () => resolve({ code: null, signal: null }));
    child.once("exit", (code, signal) => {
      grace = setTimeout(() => {
        child.stdout?.destroy();
        child.stderr?.destroy();
        resolve({ code, signal });
      }, OUTPUT_GRACE_MS);
    });
    child.once("close", (code, signal) => {
      clearTimeout(grace);
      resolve({ code, signal });
    });
  });
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// Ends the process group. It returns even when a process cannot be killed.
async function endGroup(handle: ProcessHandle): Promise<void> {
  await handle.stop("TERM");
  await Promise.race([handle.exited, sleep(STOP_GRACE_MS)]);
  // Also after the command exited: a process it started can have ignored TERM.
  await handle.stop("KILL");
  await Promise.race([handle.exited, sleep(STOP_GRACE_MS)]);
}

async function exitWithin(handle: ProcessHandle, spec: RunSpec): Promise<ExitInfo> {
  const timeoutMs = spec.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const stopped = Promise.withResolvers<Error>();
  const cancel = () => stopped.resolve(spec.signal?.reason);
  const timer = setTimeout(() => {
    const shown = [spec.command, ...spec.args].join(" ");
    const limit = `${timeoutMs / MINUTE_MS} minute(s)`;
    stopped.resolve(new Error(`'${shown}' was stopped because it ran for more than ${limit}.`));
  }, timeoutMs);
  if (spec.signal?.aborted) cancel();
  spec.signal?.addEventListener("abort", cancel, { once: true });

  try {
    const first = await Promise.race([handle.exited, stopped.promise]);
    if (!(first instanceof Error)) return first;
    await endGroup(handle);
    throw first;
  } finally {
    clearTimeout(timer);
    spec.signal?.removeEventListener("abort", cancel);
  }
}

type Sinks = { all(chunk: string): void; stdout(chunk: string): void };

function sinksOf(spec: CommandSpec): Sinks {
  return {
    all: (chunk) => spec.onOutput?.(chunk),
    stdout: (chunk) => {
      spec.onOutput?.(chunk);
      spec.onStdout?.(chunk);
    },
  };
}

function attachStdin(child: ChildProcess, stdin: Readable | undefined): void {
  if (stdin === undefined || child.stdin === null) return;
  // A child that exits early closes the pipe; its exit code reports the failure.
  child.stdin.on("error", () => undefined);
  stdin.pipe(child.stdin);
}

function stdioFor(spec: CommandSpec): ["pipe" | "ignore", "pipe", "pipe"] {
  return [spec.stdin === undefined ? "ignore" : "pipe", "pipe", "pipe"];
}

function startDirect(spec: CommandSpec): Promise<ProcessHandle> {
  const child = spawn(spec.command, [...spec.args], {
    cwd: spec.cwd,
    env: { ...spec.env },
    stdio: stdioFor(spec),
    detached: true,
  });
  const exited = exitOf(child);
  attachStdin(child, spec.stdin);
  const sinks = sinksOf(spec);
  child.stdout?.setEncoding("utf8").on("data", sinks.stdout);
  child.stderr?.setEncoding("utf8").on("data", sinks.all);

  return new Promise((resolve, reject) => {
    child.once("error", reject);
    child.once("spawn", () => {
      const pid = child.pid as number;
      resolve({
        pid,
        exited,
        async stop(signal = "TERM") {
          try {
            process.kill(-pid, signal === "TERM" ? "SIGTERM" : "SIGKILL");
          } catch (error) {
            if ((error as NodeJS.ErrnoException).code !== "ESRCH") throw error;
          }
        },
      });
    });
  });
}

function startWithSudo(spec: CommandSpec, sudoEnv: Record<string, string>): Promise<ProcessHandle> {
  // sudo must not be a process group leader here: setsid would fork and the exit code of the
  // command would be lost.
  const child = spawn("sudo", sudoArguments(spec), {
    cwd: spec.cwd,
    env: { ...spec.env },
    stdio: stdioFor(spec),
  });
  const exited = exitOf(child);
  const sinks = sinksOf(spec);
  attachStdin(child, spec.stdin);
  child.stderr?.setEncoding("utf8").on("data", sinks.all);

  return new Promise((resolve, reject) => {
    let header = "";
    let resolved = false;

    child.once("error", reject);
    exited.then((exit) => {
      if (resolved) return;
      reject(new Error(`sudo exited with code ${exit.code} before the command started.`));
    });

    child.stdout?.setEncoding("utf8").on("data", (chunk: string) => {
      if (resolved) {
        sinks.stdout(chunk);
        return;
      }

      header += chunk;
      const lineEnd = header.indexOf("\n");
      if (lineEnd === -1) return;

      const pid = Number(header.slice(0, lineEnd));
      const rest = header.slice(lineEnd + 1);
      resolved = true;
      if (!Number.isInteger(pid) || pid <= 1) {
        reject(new Error("The user-switch wrapper did not report a process id."));
        return;
      }
      if (rest !== "") sinks.stdout(rest);

      resolve({
        pid,
        exited,
        async stop(signal = "TERM") {
          const killer = spawn("sudo", sudoKillArguments(spec.user, signal, pid), {
            env: sudoEnv,
            stdio: "ignore",
          });
          await exitOf(killer);
        },
      });
    });
  });
}

export type RunnerOptions = { userSwitch: "sudo" | "none"; path: string };

export function createProcessRunner(options: RunnerOptions): ProcessRunner {
  const sudoEnv = { PATH: options.path };

  function start(spec: CommandSpec): Promise<ProcessHandle> {
    const direct = options.userSwitch === "none" || spec.user === "obrador";
    return direct ? startDirect(spec) : startWithSudo(spec, sudoEnv);
  }

  async function run(spec: RunSpec): Promise<CommandResult> {
    const keepTail = (text: string) =>
      text.length > MAX_CAPTURED_OUTPUT ? text.slice(-MAX_CAPTURED_OUTPUT) : text;
    let output = "";
    let stdout = "";

    const handle = await start({
      ...spec,
      onOutput: (chunk) => {
        output = keepTail(output + chunk);
        spec.onOutput?.(chunk);
      },
      onStdout: (chunk) => {
        stdout = keepTail(stdout + chunk);
        spec.onStdout?.(chunk);
      },
    });
    const exit = await exitWithin(handle, spec);
    return { ...exit, output, stdout };
  }

  async function stopAllOf(user: "app" | "agent", signal: "TERM" | "KILL" = "KILL"): Promise<void> {
    // Without user switching every process belongs to the developer; there is nothing safe to
    // signal.
    if (options.userSwitch === "none") return;

    const killer = spawn("sudo", ["-n", "-u", user, "--", "kill", `-${signal}`, "--", "-1"], {
      env: sudoEnv,
      stdio: "ignore",
    });
    await exitOf(killer);
  }

  async function hasProcessesOf(user: "agent"): Promise<boolean> {
    // Without user switching no process belongs to that user.
    if (options.userSwitch === "none") return false;

    // pgrep exits with 0 when it finds a process and with 1 when it finds none.
    const finder = spawn("pgrep", ["-u", user], { env: sudoEnv, stdio: "ignore" });
    const exit = await exitOf(finder);
    return exit.code === 0;
  }

  return { start, run, stopAllOf, hasProcessesOf };
}
