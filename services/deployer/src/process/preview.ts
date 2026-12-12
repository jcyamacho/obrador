import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { join } from "node:path";
import {
  openUntrustedFile,
  readFileIfExists,
  UntrustedFileError,
  writeFileAtomic,
} from "../files.ts";
import type { LogSink } from "../logs.ts";
import type { ChildEnv } from "./child-env.ts";
import type { ProcessRunner } from "./runner.ts";
import { type Clock, createSupervisor, type Phase, type SupervisorStatus } from "./supervisor.ts";

export const PREVIEW_PORT = 5173;
const MAX_LOCKFILE_BYTES = 64 * 1024 * 1024;

export type PreviewStatus = SupervisorStatus & { enabled: boolean };

export interface Preview {
  readonly enabled: boolean;
  start(): void;
  stop(): Promise<void>;
  restart(): Promise<void>;
  status(): PreviewStatus;
}

export type PreviewOptions = {
  enabled: boolean;
  runner: ProcessRunner;
  workspace: string;
  lockHashFile: string;
  childEnv: ChildEnv;
  log: LogSink;
  clock?: Clock;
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
    const dev = bun(["run", "dev", "--host", "127.0.0.1", "--port", String(PREVIEW_PORT)]);

    return needsInstall ? [install, migrate, dev] : [migrate, dev];
  }

  const supervisor = createSupervisor({
    name: "preview",
    runner: options.runner,
    log: options.log,
    phases,
    ...(options.clock === undefined ? {} : { clock: options.clock }),
  });

  return {
    enabled: options.enabled,
    start() {
      if (options.enabled) supervisor.start();
    },
    stop: () => supervisor.stop(),
    async restart() {
      await supervisor.stop();
      if (options.enabled) supervisor.start();
    },
    status: () => ({ ...supervisor.status(), enabled: options.enabled }),
  };
}
