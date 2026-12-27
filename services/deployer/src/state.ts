import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { copyFile } from "node:fs/promises";
import { dirname } from "node:path";
import { z } from "zod";
import { readFileIfExists, writeFileAtomic } from "./files.ts";
import { errorMessage, moduleLogger } from "./logging.ts";

const log = moduleLogger("state");

export const STEP_NAMES = [
  "snapshot",
  "install",
  "env",
  "check",
  "build",
  "package",
  "backup",
  "migrate",
  "start",
  "health",
  "switch",
  "prune",
] as const;

export type StepName = (typeof STEP_NAMES)[number];

const releaseSchema = z.object({
  id: z.string(),
  status: z.enum(["active", "healthy", "failed"]),
  createdAt: z.string(),
  port: z.number().nullable(),
  migrations: z.array(z.string()),
  // A rollback went to an older release, so a later one must not choose this one by itself.
  rolledBack: z.boolean().optional(),
  failedStep: z.enum(STEP_NAMES).optional(),
  error: z.string().optional(),
});

const pendingSchema = z.object({
  release: z.string(),
  requestedAt: z.string(),
  requestedBy: z.string(),
});

const lastDeploySchema = z.object({
  release: z.string(),
  status: z.enum(["running", "succeeded", "failed"]),
  startedAt: z.string(),
  finishedAt: z.string().optional(),
  failedStep: z.enum(STEP_NAMES).optional(),
  error: z.string().optional(),
});

const deployModeSchema = z.enum(["auto", "approve"]);

// What the admin did in the "Getting started" block of the panel.
const onboardingSchema = z.object({
  // "auto" shows the block until every step is done; the other two are the admin's choice.
  visibility: z.enum(["auto", "hidden", "shown"]).default("auto"),
  pairingLinkCreated: z.boolean().default(false),
  // Set by hand when the admin signed in to the model from the agent's interface.
  modelCredentialConfirmed: z.boolean().default(false),
});

const DEFAULT_ONBOARDING = {
  visibility: "auto",
  pairingLinkCreated: false,
  modelCredentialConfirmed: false,
} as const;

const stateSchema = z.object({
  releases: z.array(releaseSchema).default([]),
  pending: z.array(pendingSchema).default([]),
  lastDeploy: lastDeploySchema.nullable().default(null),
  // The mode an admin chose in the panel. Null until someone chooses: DEPLOY_MODE applies then.
  deployMode: deployModeSchema.nullable().default(null),
  onboarding: onboardingSchema.default(DEFAULT_ONBOARDING),
});

export type ReleaseRecord = z.infer<typeof releaseSchema>;
export type PendingApproval = z.infer<typeof pendingSchema>;
export type LastDeploy = z.infer<typeof lastDeploySchema>;
export type DeployMode = z.infer<typeof deployModeSchema>;
export type State = z.infer<typeof stateSchema>;

export type OnboardingState = z.infer<typeof onboardingSchema>;

export const EMPTY_STATE: State = {
  releases: [],
  pending: [],
  lastDeploy: null,
  deployMode: null,
  onboarding: DEFAULT_ONBOARDING,
};

export function withOnboarding(state: State, change: Partial<OnboardingState>): State {
  return { ...state, onboarding: { ...state.onboarding, ...change } };
}

// A stored mode wins over the DEPLOY_MODE variable, which is only the initial value.
export function effectiveDeployMode(state: State, initial: DeployMode): DeployMode {
  return state.deployMode ?? initial;
}

// Pending requests are left alone: switching to `auto` must not publish anything by itself.
export function withDeployMode(state: State, mode: DeployMode): State {
  return { ...state, deployMode: mode };
}

export function activeRelease(state: State): ReleaseRecord | undefined {
  return state.releases.find((release) => release.status === "active");
}

export function findRelease(state: State, id: string): ReleaseRecord | undefined {
  return state.releases.find((release) => release.id === id);
}

function demoted(release: ReleaseRecord, activated: ReleaseRecord): ReleaseRecord {
  if (release.status === "failed") return release;
  // Serving a release again skips every release that was deployed after it.
  const rolledBack = release.rolledBack === true || release.createdAt > activated.createdAt;
  return { ...release, status: "healthy", port: null, rolledBack };
}

export type Activation = { id: string; port: number; at: string; migrations?: string[] };

// A deploy passes `migrations` and gets a fresh record. A rollback or a boot omits it and keeps
// the record the release already has.
export function withActivated(state: State, activation: Activation): State {
  const existing = findRelease(state, activation.id);
  const isNewDeploy = activation.migrations !== undefined || existing === undefined;
  const base: ReleaseRecord = isNewDeploy
    ? {
        id: activation.id,
        status: "active",
        createdAt: activation.at,
        port: activation.port,
        migrations: activation.migrations ?? [],
      }
    : { ...existing, status: "active", port: activation.port, rolledBack: false };

  const others = state.releases
    .filter((release) => release.id !== activation.id)
    .map((release) => demoted(release, base));
  return { ...state, releases: [...others, base] };
}

export type Failure = {
  id: string;
  step: StepName;
  error: string;
  at: string;
  migrations: string[];
};

export function withFailed(state: State, failure: Failure): State {
  const record: ReleaseRecord = {
    id: failure.id,
    status: "failed",
    createdAt: failure.at,
    port: null,
    migrations: failure.migrations,
    failedStep: failure.step,
    error: failure.error,
  };
  const others = state.releases.filter((release) => release.id !== failure.id);
  return { ...state, releases: [...others, record] };
}

export function withPending(state: State, pending: PendingApproval): State {
  const others = state.pending.filter((entry) => entry.release !== pending.release);
  return { ...state, pending: [...others, pending] };
}

export function withoutPending(state: State, release: string): State {
  return { ...state, pending: state.pending.filter((entry) => entry.release !== release) };
}

// A release that went live replaces the requests made before its own: approving one of them would
// take the website back to older code.
export function withoutPendingUntil(state: State, requestedAt: string): State {
  return { ...state, pending: state.pending.filter((entry) => entry.requestedAt > requestedAt) };
}

export function withoutReleases(state: State, ids: readonly string[]): State {
  return { ...state, releases: state.releases.filter((release) => !ids.includes(release.id)) };
}

export function withLastDeploy(state: State, lastDeploy: LastDeploy): State {
  return { ...state, lastDeploy };
}

// After a restart nothing is running: an interrupted deploy is recorded as failed.
export function withInterruptedDeploy(state: State, at: string): State {
  if (state.lastDeploy?.status !== "running") return state;
  const lastDeploy: LastDeploy = {
    ...state.lastDeploy,
    status: "failed",
    finishedAt: at,
    error: "The deployer restarted while this deploy was running.",
  };
  return { ...state, lastDeploy };
}

function newestFirst(a: ReleaseRecord, b: ReleaseRecord): number {
  return b.createdAt.localeCompare(a.createdAt);
}

// The releases that a rollback chooses by itself, the next one first.
function rollbackOrder(releases: readonly ReleaseRecord[]): ReleaseRecord[] {
  return releases
    .filter((release) => release.status === "healthy" && release.rolledBack !== true)
    .sort(newestFirst);
}

// Usable releases and failed deploys are counted apart, so a run of failed deploys cannot push
// out the releases that a rollback needs. For the same reason, the releases that a rollback left
// behind go before the others. The active release always stays.
export function selectPrune(releases: readonly ReleaseRecord[], keep: number): string[] {
  const active = releases.filter((release) => release.status === "active");
  const rolledBack = releases
    .filter((release) => release.status === "healthy" && release.rolledBack === true)
    .sort(newestFirst);
  const healthy = [...rollbackOrder(releases), ...rolledBack];
  const failed = releases.filter((release) => release.status === "failed").sort(newestFirst);

  const healthyKept = Math.max(keep - active.length, 0);
  const removedHealthy = healthy.slice(healthyKept);
  const removedFailed = failed.slice(keep);
  return [...removedHealthy, ...removedFailed].map((release) => release.id);
}

export type RollbackChoice = { ok: true; id: string } | { ok: false; message: string };

export function rollbackTarget(state: State, requested: string | undefined): RollbackChoice {
  const active = activeRelease(state);

  if (requested !== undefined) {
    const release = findRelease(state, requested);
    if (release === undefined) {
      return { ok: false, message: `Release ${requested} is not available. Run 'obrador status'.` };
    }
    if (release.status === "active") {
      return { ok: false, message: `Release ${requested} is already active.` };
    }
    if (release.status === "failed") {
      return { ok: false, message: `Release ${requested} failed its deploy and cannot serve.` };
    }
    return { ok: true, id: release.id };
  }

  const previous = rollbackOrder(state.releases).find(
    (release) => active === undefined || release.createdAt < active.createdAt,
  );
  if (previous === undefined) {
    return { ok: false, message: "There is no earlier release to roll back to." };
  }
  return { ok: true, id: previous.id };
}

export interface StateStore {
  read(): Promise<State>;
  update(change: (state: State) => State): Promise<State>;
}

export function createMemoryStateStore(initial: State = EMPTY_STATE): StateStore {
  let state = initial;
  return {
    read: async () => state,
    update: async (change) => {
      state = change(state);
      return state;
    },
  };
}

function parseState(text: string): State {
  return stateSchema.parse(JSON.parse(text));
}

function isReadable(text: string): boolean {
  try {
    parseState(text);
    return true;
  } catch {
    return false;
  }
}

// Replaces a state file that is damaged or that another version wrote with an empty state, so the
// deployer can start. Returns the path of the copy it keeps, or null when the file was readable.
// The mode that an admin chose is lost with the file. The new state asks for approval, because
// `auto` could publish what the admin wanted to review.
export async function replaceUnreadableState(file: string, now: Date): Promise<string | null> {
  const text = await readFileIfExists(file);
  if (text === null || isReadable(text)) return null;

  const copy = `${file}.unreadable-${now.toISOString()}`;
  await copyFile(file, copy);
  await writeState(file, withDeployMode(EMPTY_STATE, "approve"));
  return copy;
}

async function writeState(file: string, state: State): Promise<void> {
  const text = `${JSON.stringify(state, null, 2)}\n`;
  await writeFileAtomic(file, text, { mode: 0o600 });
}

export function createFileStateStore(file: string): StateStore {
  let queue: Promise<unknown> = Promise.resolve();

  async function read(): Promise<State> {
    const text = await readFileIfExists(file);
    if (text === null) return EMPTY_STATE;
    return parseState(text);
  }

  async function apply(change: (state: State) => State): Promise<State> {
    const current = await read();
    const next = change(current);
    await writeState(file, next);
    return next;
  }

  return {
    read,
    update(change) {
      // Updates run one after another so that two read-modify-write cycles never interleave.
      const result = queue.then(() => apply(change));
      queue = result.catch(() => undefined);
      return result;
    },
  };
}

export type LockHolder = {
  operation: "deploy" | "rollback" | "restore" | "restart of the website" | "stop of the agent";
  by: string;
  since: string;
};

export interface DeployLock {
  tryAcquire(holder: LockHolder): (() => void) | null;
  holder(): LockHolder | null;
}

// The deployer is one process, so the lock lives in memory. The file only makes it visible to an
// operator; the boot sequence removes a file left by a crash.
export function createDeployLock(file?: string): DeployLock {
  let current: LockHolder | null = null;

  // The lock is held without its file too. On a full disk an error here would leave it held.
  function show(holder: LockHolder): void {
    if (file === undefined) return;
    try {
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, `${JSON.stringify(holder)}\n`, { mode: 0o600 });
    } catch (error) {
      log.error("Cannot write {file}: {message}", { file, message: errorMessage(error) });
    }
  }

  return {
    tryAcquire(holder) {
      if (current !== null) return null;
      current = holder;
      show(holder);

      return () => {
        current = null;
        if (file !== undefined) rmSync(file, { force: true });
      };
    },
    holder: () => current,
  };
}

export function lockedMessage(holder: LockHolder): string {
  return `A ${holder.operation} started by ${holder.by} at ${holder.since} is still running. Wait for it to finish ('obrador status' shows it), then try again.`;
}
