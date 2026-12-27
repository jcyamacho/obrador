import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { AppEnv, Variables } from "@/app-env.ts";
import type { TestAccount } from "@/auth/test-accounts.ts";
import { type Paths, resolvePaths } from "@/config.ts";
import type { ApprovalStart, PanelOperations, Result, Status } from "@/deployer.ts";
import type { GitMirror } from "@/git/mirror.ts";
import type { DeployEvent, PipelineDeps } from "@/pipeline/context.ts";
import type { ChildEnv } from "@/process/child-env.ts";
import type { PartsMemory } from "@/process/memory.ts";
import type { ReleaseProcesses } from "@/process/releases.ts";
import type { CommandResult, CommandSpec, ProcessRunner, RunSpec } from "@/process/runner.ts";
import type { BackupFailure } from "@/db/daily-backups.ts";
import type { MediaUsage } from "@/db/media.ts";
import type { Onboarding } from "@/onboarding.ts";
import { createMemoryStateStore, EMPTY_STATE, type State, type StateStore } from "@/state.ts";

export const SHA_A = "a".repeat(40);
export const SHA_B = "b".repeat(40);
export const SHA_C = "c".repeat(40);

export function tempDir(): string {
  return mkdtempSync(join(tmpdir(), "obrador-test-"));
}

export type FakeRunnerOptions = {
  sha?: string;
  dirtyTree?: boolean;
  // Return true to make that command exit with code 1.
  failOn?: (spec: CommandSpec) => boolean;
  // Runs after the fake `bun run build` wrote its output, to tamper with it.
  afterBuild?: (buildDir: string) => void;
  // Awaited before each command; lets a test hold a deploy in the middle.
  gate?: () => Promise<void>;
};

export type FakeRunner = ProcessRunner & { calls: CommandSpec[] };

// True for `bun <words...>`, for example isBun(spec, "run", "build").
export function isBun(spec: CommandSpec, ...words: string[]): boolean {
  return spec.command === "bun" && words.every((word, index) => spec.args[index] === word);
}

function ok(output = ""): CommandResult {
  return { code: 0, signal: null, output, stdout: output };
}

function writeBuildOutput(buildDir: string): void {
  mkdirSync(join(buildDir, ".output", "server"), { recursive: true });
  mkdirSync(join(buildDir, "drizzle", "meta"), { recursive: true });
  writeFileSync(join(buildDir, ".output", "server", "index.mjs"), "// server\n");
  writeFileSync(join(buildDir, "drizzle", "0000_init.sql"), "create table t (id int);\n");
  const journal = { entries: [{ idx: 0, when: 1000, tag: "0000_init", breakpoints: true }] };
  writeFileSync(join(buildDir, "drizzle", "meta", "_journal.json"), JSON.stringify(journal));
}

// Stands in for the commands the pipeline runs as `agent` and `app`. File-moving commands act on
// the real temporary directory, so the packaging code under test reads a real archive.
export function fakeRunner(options: FakeRunnerOptions = {}): FakeRunner {
  const calls: CommandSpec[] = [];

  function emulate(spec: CommandSpec): CommandResult {
    const { command, args } = spec;
    const paths = args.filter((arg) => arg.startsWith("/"));

    if (command === "git" && args[0] === "rev-parse") return ok(`${options.sha ?? SHA_A}\n`);
    if (command === "git" && args[0] === "status")
      return ok(options.dirtyTree ? " M src/a.ts\n" : "");
    if (command === "git" && args[0] === "archive") {
      const output = args.find((arg) => arg.startsWith("--output="))?.slice("--output=".length);
      writeFileSync(output as string, "source");
      return ok();
    }
    if (command === "rm") {
      for (const path of paths) rmSync(path, { recursive: true, force: true });
      return ok();
    }
    if (command === "mkdir") {
      for (const path of paths) mkdirSync(path, { recursive: true });
      return ok();
    }
    if (command === "tar" && args[0] === "-xf") return ok();
    if (command === "tar") {
      const result = spawnSync("tar", [...args], {
        encoding: "utf8",
        env: { ...process.env, COPYFILE_DISABLE: "1" },
      });
      const output = `${result.stdout}${result.stderr}`;
      return { code: result.status, signal: null, output, stdout: result.stdout };
    }
    if (isBun(spec, "run", "build")) {
      writeBuildOutput(spec.cwd);
      options.afterBuild?.(spec.cwd);
      return ok("built\n");
    }
    return ok();
  }

  async function run(spec: RunSpec): Promise<CommandResult> {
    calls.push(spec);
    await options.gate?.();
    spec.signal?.throwIfAborted();
    const failed = options.failOn?.(spec) === true;
    const result = failed ? { code: 1, signal: null, output: "boom\n", stdout: "" } : emulate(spec);
    if (result.output !== "") spec.onOutput?.(result.output);
    return result;
  }

  return {
    calls,
    run,
    start: async () => {
      throw new Error("The fake runner does not start long-running processes.");
    },
    stopAllOf: async () => undefined,
    hasProcessesOf: async () => false,
  };
}

export type FakeReleases = ReleaseProcesses & {
  started: Array<{ id: string; port: number }>;
  stopped: string[];
  delayedStops: Array<{ id: string; delayMs: number }>;
  crashed: Set<string>;
};

export function fakeReleases(running: Record<string, number> = {}): FakeReleases {
  const ports = new Map(Object.entries(running));
  const fake: FakeReleases = {
    started: [],
    stopped: [],
    delayedStops: [],
    crashed: new Set(),
    async start(id, port) {
      ports.set(id, port);
      fake.started.push({ id, port });
    },
    async stop(id) {
      ports.delete(id);
      fake.stopped.push(id);
    },
    stopAfter(id, delayMs) {
      fake.delayedStops.push({ id, delayMs });
    },
    ports: () => new Map(ports),
    restarts: (id) => (fake.crashed.has(id) ? 1 : 0),
    async stopAll() {},
  };
  return fake;
}

export const fakeChildEnv: ChildEnv = {
  plain: (user, extra = {}) => ({ ...extra, PATH: "/bin", USER: user }),
  dev: async (extra = {}) => ({ ...extra, PATH: "/bin", DATABASE_URL: "file:/dev.db" }),
  release: async (port) => ({ PATH: "/bin", PORT: String(port), DATABASE_URL: "file:/prod.db" }),
  prodValues: async () => ["prod-secret-value"],
};

export const fakeMirror: GitMirror = {
  importCommit: async () => undefined,
  importSeed: async () => undefined,
  diff: async (base) => ({ base, text: "", truncated: false }),
  push: async () => ({ ok: true, output: "" }),
};

export type Harness = {
  deps: PipelineDeps;
  paths: Paths;
  runner: FakeRunner;
  releases: FakeReleases;
  state: StateStore;
  proxyPorts: Array<number | null>;
  // How many times the proxy configuration was written again without a new port.
  proxyRefreshes(): number;
  backups: string[];
  applied: string[];
  // One entry per call that made sure the production database file exists.
  ensured: number[];
  events: DeployEvent[];
  emit(event: DeployEvent): void;
  logText(): string;
};

export type HarnessOptions = FakeRunnerOptions & {
  pending?: string[];
  healthy?: boolean;
  backupFails?: boolean;
  migrationFails?: boolean;
  proxyFailsOnPort?: number;
  initial?: State;
};

export function seedState(): State {
  return {
    releases: [
      {
        id: "seed",
        status: "active",
        createdAt: "2026-01-01T00:00:00.000Z",
        port: 5000,
        migrations: [],
      },
    ],
    pending: [],
    lastDeploy: null,
    deployMode: null,
    onboarding: EMPTY_STATE.onboarding,
  };
}

// A pipeline wired to fakes over a real temporary /data tree, with the seed release active on
// port 5000.
export function createHarness(options: HarnessOptions = {}): Harness {
  const root = tempDir();
  const paths = resolvePaths(join(root, "data"), join(root, "run"), join(root, "seed"));
  for (const directory of [
    paths.workspace,
    paths.builds,
    paths.backups,
    paths.state,
    join(paths.releases, "seed"),
  ]) {
    mkdirSync(directory, { recursive: true });
  }
  symlinkSync(join("releases", "seed"), paths.current);

  const runner = fakeRunner(options);
  const releases = fakeReleases({ seed: 5000 });
  const state = createMemoryStateStore(options.initial ?? seedState());
  const proxyPorts: Array<number | null> = [];
  let proxyRefreshes = 0;
  const backups: string[] = [];
  const applied: string[] = [];
  const ensured: number[] = [];
  const events: DeployEvent[] = [];
  const logLines: string[] = [];
  let now = Date.parse("2026-06-01T12:00:00.000Z");

  const deps: PipelineDeps = {
    paths,
    releasesKeep: 5,
    healthTimeoutSeconds: 5,
    pushEnabled: false,
    runner,
    childEnv: fakeChildEnv,
    database: {
      ensure: async () => {
        ensured.push(1);
      },
      pending: async () => options.pending ?? ["0000_init"],
      migrate: async (directory) => {
        if (options.migrationFails) throw new Error("table t already exists");
        applied.push(directory);
        return "Migrations applied.";
      },
      backup: async (file) => {
        if (options.backupFails) throw new Error("disk full");
        writeFileSync(file, "backup");
        backups.push(file);
      },
      restore: async () => null,
    },
    releases,
    proxy: {
      apply: async (port) => {
        if (port !== null && port === options.proxyFailsOnPort) throw new Error("disk full");
        proxyPorts.push(port);
      },
      refresh: async () => {
        proxyRefreshes += 1;
      },
    },
    state,
    probe: async () => options.healthy ?? true,
    portInUse: async () => false,
    mirror: fakeMirror,
    clock: {
      now: () => new Date(now),
      sleep: async (ms) => {
        now += ms;
      },
    },
    openDeployLog: () => ({ write: (text) => logLines.push(text) }),
  };

  return {
    deps,
    paths,
    runner,
    releases,
    state,
    proxyPorts,
    proxyRefreshes: () => proxyRefreshes,
    backups,
    applied,
    ensured,
    events,
    emit: (event) => events.push(event),
    logText: () => logLines.join(""),
  };
}

export function releaseExists(paths: Paths, id: string): boolean {
  return existsSync(join(paths.releases, id));
}

export type FakeOperations = PanelOperations & { calls: Array<{ name: string; args: unknown[] }> };

export const PROD_SECRET = "prod-value-that-must-stay-private";

// Not valid UTF-8, so a test sees when an answer treats the file as text.
export const ZIP_BYTES = new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0xff, 0x00, 0xfe]);

export const TEST_ACCOUNTS: TestAccount[] = [
  { id: "test-user", role: "user", email: "user@preview.test", password: "user-password" },
  { id: "test-admin", role: "admin", email: "admin@preview.test", password: "admin-password" },
];

export function emptyStatus(): Status {
  return {
    deployMode: "auto",
    active: null,
    releases: [],
    lastDeploy: null,
    running: null,
    pending: [],
    preview: { enabled: true, state: "running", pid: 1, restarts: 0, lastExit: null },
    agent: "running",
    website: "online",
  };
}

export type FakeOperationData = {
  status?: Status;
  logLines?: string[];
  devVariables?: Variables;
  userVariables?: AppEnv;
  onboarding?: Onboarding;
  mediaUsage?: MediaUsage | null;
  backupFailures?: BackupFailure[];
  memory?: PartsMemory | null;
};

export function fakeOperations(data: FakeOperationData = {}): FakeOperations {
  const calls: FakeOperations["calls"] = [];
  const record = (name: string, args: unknown[]) => calls.push({ name, args });
  const done = (name: string, args: unknown[]): Promise<Result> => {
    record(name, args);
    return Promise.resolve({ ok: true, message: `${name} done` });
  };

  return {
    calls,
    async deploy(caller, emit) {
      record("deploy", [caller]);
      emit({ type: "step", step: "snapshot", status: "start" });
      emit({ type: "done", release: SHA_A, pending: false, message: "live" });
    },
    status: async () => data.status ?? emptyStatus(),
    logs: async (query) => {
      record("logs", [query]);
      return {
        ok: true,
        kind: query.kind,
        release: query.release ?? null,
        lines: data.logLines ?? [],
      };
    },
    rollback: (release, caller) => done("rollback", [release, caller]),
    restartPreview: (caller) => done("restartPreview", [caller]),
    testAccounts: async () => ({ ok: true, accounts: TEST_ACCOUNTS }),
    async resetTestAccounts(caller) {
      record("resetTestAccounts", [caller]);
      return { ok: true, accounts: TEST_ACCOUNTS };
    },
    resetDevDatabase: (caller) => done("resetDevDatabase", [caller]),
    env: async () => ({
      prod: { names: ["DATABASE_URL", "STRIPE_KEY"] },
      dev: { variables: data.devVariables ?? { DATABASE_URL: "file:/data/db/dev/app.db" } },
    }),
    async approve(release, actor): Promise<ApprovalStart> {
      record("approve", [release, actor]);
      return { ok: true, finished: Promise.resolve({ ok: true, release }) };
    },
    reject: (release, actor) => done("reject", [release, actor]),
    approvalDiff: async () => ({ base: "seed", text: "", truncated: false }),
    userVariables: async () => data.userVariables ?? { prod: { STRIPE_KEY: PROD_SECRET }, dev: {} },
    setVariable: (kind, name, value, actor) => done("setVariable", [kind, name, value, actor]),
    deleteVariable: (kind, name, actor) => done("deleteVariable", [kind, name, actor]),
    restartRelease: (actor) => done("restartRelease", [actor]),
    cancelRunning: (actor) => done("cancelRunning", [actor]),
    stopPreview: (actor) => done("stopPreview", [actor]),
    startPreview: (actor) => done("startPreview", [actor]),
    stopAgent: (actor) => done("stopAgent", [actor]),
    startAgent: (actor) => done("startAgent", [actor]),
    websiteState: () => (data.status ?? emptyStatus()).website,
    takeWebsiteOffline: (actor) => done("takeWebsiteOffline", [actor]),
    putWebsiteOnline: (actor) => done("putWebsiteOnline", [actor]),
    backups: async () => [],
    backupFailures: () => data.backupFailures ?? [],
    restoreBackup: (name, actor) => done("restoreBackup", [name, actor]),
    setDeployMode: (mode, actor) => done("setDeployMode", [mode, actor]),
    onboarding: async () => data.onboarding ?? { visible: false, steps: [] },
    mediaUsage: async () =>
      data.mediaUsage === undefined ? { images: 0, bytes: 0 } : data.mediaUsage,
    memory: async () => data.memory ?? null,
    setOnboardingVisibility: (visibility, actor) =>
      done("setOnboardingVisibility", [visibility, actor]),
    confirmModelCredential: (actor) => done("confirmModelCredential", [actor]),
    pairingLink: async (baseUrl) => {
      record("pairingLink", [baseUrl]);
      return { kind: "link", url: `${baseUrl}/pair#token=abc` };
    },
    downloadCode: async (actor) => {
      record("downloadCode", [actor]);
      const content = new Blob([ZIP_BYTES]).stream();
      return { kind: "archive", fileName: "my-site-2026-06-01-aaaaaaaaaa.zip", content };
    },
    openAgent: async (baseUrl, cookies) => {
      record("openAgent", [baseUrl, cookies]);
      return { kind: "open", url: `${baseUrl}/pair#token=abc` };
    },
  };
}
