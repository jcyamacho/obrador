import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { join } from "node:path";
import {
  openUntrustedFile,
  readFileIfExists,
  UntrustedFileError,
  writeFileAtomic,
} from "@/files.ts";
import type { LogSink } from "@/logs.ts";
import type { ChildEnv } from "./child-env.ts";
import { createPreviewGate, type GateTransport, tcpTransport } from "./preview-gate.ts";
import type { ProcessRunner } from "./runner.ts";
import {
  type Clock,
  createSupervisor,
  type Phase,
  type SupervisorStatus,
  systemClock,
} from "./supervisor.ts";

export const PREVIEW_PORT = 5173;
// Where the dev server listens while the gate holds the preview port.
export const DEV_SERVER_PORT = 5174;
const LISTEN_RETRY_MS = 5000;
const MAX_LOCKFILE_BYTES = 64 * 1024 * 1024;

// "sleeping": the dev server is stopped and starts with the next connection to the preview.
export type PreviewStatus = Omit<SupervisorStatus, "state"> & {
  enabled: boolean;
  state: SupervisorStatus["state"] | "sleeping";
};

export interface Preview {
  readonly enabled: boolean;
  start(): void;
  stop(): Promise<void>;
  restart(): Promise<void>;
  status(): PreviewStatus;
}

export type PreviewOptions = {
  enabled: boolean;
  // Time without an open connection after which the dev server stops. 0 keeps it running, with
  // no gate in front of it.
  idleMs: number;
  runner: ProcessRunner;
  workspace: string;
  lockHashFile: string;
  childEnv: ChildEnv;
  log: LogSink;
  clock?: Clock;
  transport?: GateTransport;
};

// The workspace belongs to the agent: the lockfile is only hashed, and never through a link.
async function lockfileFingerprint(workspace: string): Promise<string> {
  try {
    const handle = await openUntrustedFile(join(workspace, "bun.lock"), MAX_LOCKFILE_BYTES);
    const content = await handle.readFile();
    await handle.close();
    return createHash("sha256").update(content).digest("hex");
  } catch (error) {
    if (error instanceof UntrustedFileError) return "none";
    throw error;
  }
}

export function createPreview(options: PreviewOptions): Preview {
  const onDemand = options.idleMs > 0;
  const devServerPort = onDemand ? DEV_SERVER_PORT : PREVIEW_PORT;
  const clock = options.clock ?? systemClock;

  async function phases(): Promise<Phase[]> {
    const env = await options.childEnv.dev();
    const fingerprint = await lockfileFingerprint(options.workspace);
    const installed = await readFileIfExists(options.lockHashFile);
    const hasModules = existsSync(join(options.workspace, "node_modules"));
    const needsInstall = !hasModules || installed !== fingerprint;

    const bun = (args: string[]): Phase => ({
      user: "agent",
      command: "bun",
      args,
      cwd: options.workspace,
      env,
    });
    const install: Phase = {
      ...bun(["install"]),
      onSuccess: () => writeFileAtomic(options.lockHashFile, fingerprint, { mode: 0o600 }),
    };
    const migrate = bun(["run", "db:migrate"]);
    const dev = bun(["run", "dev", "--host", "127.0.0.1", "--port", String(devServerPort)]);

    return needsInstall ? [install, migrate, dev] : [migrate, dev];
  }

  const supervisor = createSupervisor({
    name: "preview",
    runner: options.runner,
    log: options.log,
    phases,
    ...(options.clock === undefined ? {} : { clock: options.clock }),
  });

  let stopping: Promise<void> | null = null;

  const gate = onDemand
    ? createPreviewGate({
        transport: options.transport ?? tcpTransport(PREVIEW_PORT, DEV_SERVER_PORT),
        idleMs: options.idleMs,
        wake: startDevServer,
        sleep: () => void stopDevServer(),
      })
    : null;
  let gateOpen = false;

  function startDevServer(): void {
    // A stop in progress starts the dev server again itself when a connection is waiting.
    if (stopping === null) supervisor.start();
  }

  function stopDevServer(): Promise<void> {
    stopping ??= supervisor.stop().finally(() => {
      stopping = null;
      if (gate !== null && gate.connections() > 0) supervisor.start();
    });
    return stopping;
  }

  // The agent can run a server of its own on the preview port, so a failed listen is retried.
  async function openGate(openedGate: NonNullable<typeof gate>): Promise<void> {
    gateOpen = true;
    let reported = false;

    while (gateOpen) {
      try {
        await openedGate.open();
        return;
      } catch (error) {
        const reason = error instanceof Error ? error.message : String(error);
        if (!reported) {
          options.log.write(
            `[obrador] preview: cannot listen on port ${PREVIEW_PORT} (${reason}); retrying\n`,
          );
        }
        reported = true;
        await clock.sleep(LISTEN_RETRY_MS);
      }
    }
  }

  return {
    enabled: options.enabled,
    start() {
      if (!options.enabled) return;
      if (gate === null) supervisor.start();
      else void openGate(gate);
    },
    async stop() {
      gateOpen = false;
      await gate?.close();
      await stopDevServer();
    },
    async restart() {
      if (!options.enabled) return;
      const wasStopped = supervisor.status().state === "stopped";
      await stopDevServer();
      // On demand, a sleeping preview stays asleep until its next connection.
      if (gate === null || !wasStopped) supervisor.start();
    },
    status() {
      const current = supervisor.status();
      const sleeping = gateOpen && current.state === "stopped";
      return { ...current, state: sleeping ? "sleeping" : current.state, enabled: options.enabled };
    },
  };
}
