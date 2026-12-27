import { existsSync } from "node:fs";
import { rm } from "node:fs/promises";
import { join } from "node:path";
import {
  type AppEnv,
  type AppEnvSource,
  type EnvKind,
  type Variables,
  validateVariable,
  withoutVariable,
  withVariable,
} from "./app-env.ts";
import type { TestAccounts, TestAccountsResult } from "./auth/test-accounts.ts";
import { type BackupInfo, isRestorable, listBackups } from "./db/backup.ts";
import type { BackupFailure } from "./db/daily-backups.ts";
import { type MediaUsage, readMediaUsage } from "./db/media.ts";
import type { ReplacedData } from "./db/prod.ts";
import { sidecarFiles } from "./db/sqlite.ts";
import { writeFileAtomic } from "./files.ts";
import type { Diff } from "./git/mirror.ts";
import { errorMessage, moduleLogger } from "./logging.ts";
import { type LogSink, readTail } from "./logs.ts";
import { describeOnboarding, type Onboarding } from "./onboarding.ts";
import { type Emit, failureHint, type PipelineDeps, StepError } from "./pipeline/context.ts";
import { type DeployOutcome, runDeploy } from "./pipeline/deploy.ts";
import { restoreProduction } from "./pipeline/restore.ts";
import { runRollback } from "./pipeline/rollback.ts";
import { installedCurrent, serveRelease } from "./pipeline/serve.ts";
import { assertCleanTree, resolveMain } from "./pipeline/snapshot.ts";
import { createSourceArchive, type SourceArchive } from "./pipeline/source-archive.ts";
import type { Agent, AgentState } from "./process/agent.ts";
import type { PartsMemory } from "./process/memory.ts";
import type { Preview, PreviewStatus } from "./process/preview.ts";
import { publicUrl } from "./public-url.ts";
import { isReleaseId } from "./release-id.ts";
import {
  activeRelease,
  type DeployLock,
  type DeployMode,
  effectiveDeployMode,
  type LastDeploy,
  type LockHolder,
  lockedMessage,
  type PendingApproval,
  type ReleaseRecord,
  withDeployMode,
  withOnboarding,
  withoutPending,
  withPending,
} from "./state.ts";
import type { PairingResult } from "./t3/pairing.ts";
import type { BrowserLink } from "./t3/session.ts";
import type { Website, WebsiteState } from "./website.ts";

const log = moduleLogger("deployer");

export type Result = { ok: true; message: string } | { ok: false; message: string };

const PREVIEW_OFF: { ok: false; message: string } = {
  ok: false,
  message: "The preview is off: PREVIEW_HOST is not set for this appliance.",
};

export type Status = {
  deployMode: DeployMode;
  active: ReleaseRecord | null;
  releases: ReleaseRecord[];
  lastDeploy: LastDeploy | null;
  running: LockHolder | null;
  pending: PendingApproval[];
  preview: PreviewStatus;
  agent: AgentState;
  website: WebsiteState;
};

export type LogKind = "deploy" | "release" | "preview";
export type LogsQuery = { kind: LogKind; release: string | undefined; tail: number };
export type LogsResult =
  | { ok: true; kind: LogKind; release: string | null; lines: string[] }
  | { ok: false; message: string };

export type EnvListing = { prod: { names: string[] }; dev: { variables: Variables } };

export type ApprovalStart =
  { ok: true; finished: Promise<DeployOutcome> } | { ok: false; message: string };

// What the socket may do. The socket handler receives only this part of the deployer.
export interface SocketOperations {
  deploy(caller: string, emit: Emit): Promise<void>;
  status(): Promise<Status>;
  logs(query: LogsQuery): Promise<LogsResult>;
  rollback(release: string | undefined, caller: string): Promise<Result>;
  restartPreview(caller: string): Promise<Result>;
  // The accounts that exist only in the preview. They open nothing outside it, so the agent may
  // have them.
  testAccounts(): Promise<TestAccountsResult>;
  resetTestAccounts(caller: string): Promise<TestAccountsResult>;
  resetDevDatabase(caller: string): Promise<Result>;
  env(): Promise<EnvListing>;
}

// Where to send a browser that asked for the agent, or why it cannot go there.
export type AgentOpening = { kind: "open"; url: string } | { kind: "unavailable"; message: string };

// A copy of the website's code, or why there is none.
export type CodeDownload =
  ({ kind: "archive" } & SourceArchive) | { kind: "unavailable"; message: string };

export interface PanelOperations extends SocketOperations {
  approve(release: string, actor: string): Promise<ApprovalStart>;
  reject(release: string, actor: string): Promise<Result>;
  approvalDiff(release: string): Promise<Diff>;
  userVariables(): Promise<AppEnv>;
  setVariable(kind: EnvKind, name: string, value: string, actor: string): Promise<Result>;
  deleteVariable(kind: EnvKind, name: string, actor: string): Promise<Result>;
  restartRelease(actor: string): Promise<Result>;
  // Stops the deploy or the rollback that is running. What is live stays live.
  cancelRunning(actor: string): Promise<Result>;
  // A stopped preview refuses connections until it is started again, here or by the agent
  // with "obrador preview restart".
  stopPreview(actor: string): Promise<Result>;
  startPreview(actor: string): Promise<Result>;
  // Stopping ends every process of user `agent`: T3 Code, the agent's tasks and the dev server
  // of the preview. Only the panel can do it; there is no socket route for it.
  stopAgent(actor: string): Promise<Result>;
  startAgent(actor: string): Promise<Result>;
  websiteState(): WebsiteState;
  // Closes the website to visitors. The active release keeps running, and a deploy does not open
  // the website again. Only the panel can do it; there is no socket route for it.
  takeWebsiteOffline(actor: string): Promise<Result>;
  putWebsiteOnline(actor: string): Promise<Result>;
  backups(): Promise<BackupInfo[]>;
  // The databases that the last daily backup could not copy.
  backupFailures(): BackupFailure[];
  restoreBackup(name: string, actor: string): Promise<Result>;
  pairingLink(baseUrl: string): Promise<PairingResult>;
  // Finds the address that opens the agent in the browser that sent `cookies`. A browser that is
  // not linked to the agent yet gets a one-time link, which links it on arrival.
  openAgent(baseUrl: string, cookies: string | undefined): Promise<AgentOpening>;
  onboarding(): Promise<Onboarding>;
  // The files of the last commit of `main`, published or not. The caller must read or cancel the
  // content.
  downloadCode(actor: string): Promise<CodeDownload>;
  // Images in the production media store, or null when the figure cannot be read.
  mediaUsage(): Promise<MediaUsage | null>;
  // Memory that each part of the installation holds, or null when it cannot be read.
  memory(): Promise<PartsMemory | null>;
  setOnboardingVisibility(visibility: "hidden" | "shown", actor: string): Promise<Result>;
  confirmModelCredential(actor: string): Promise<Result>;
  // Only the panel can change the mode; there is no socket route for it.
  setDeployMode(mode: DeployMode, actor: string): Promise<Result>;
}

export type DeployerDeps = {
  pipeline: PipelineDeps;
  // The DEPLOY_MODE variable. It applies until an admin stores a mode from the panel.
  initialDeployMode: DeployMode;
  agentHost: string;
  // Starts the file name of a downloaded copy of the code.
  projectName: string;
  lock: DeployLock;
  agent: Agent;
  website: Website;
  preview: Preview;
  previewLog: LogSink;
  testAccounts: TestAccounts;
  appEnv: AppEnvSource;
  readUserVariables(): Promise<AppEnv>;
  // Stores the user variables and rewrites both rendered env files.
  saveUserVariables(env: AppEnv): Promise<void>;
  backupFailures(): BackupFailure[];
  createPairingLink(baseUrl: string): Promise<PairingResult>;
  readBrowserLink(cookies: string | undefined): Promise<BrowserLink>;
  // `previewGroup` is the process group of the preview's dev server, or null when it is not
  // running.
  readMemory(previewGroup: number | null): Promise<PartsMemory | null>;
  modelCredentialConfigured: boolean;
};

// What the agent reads after it changed the active release of a website that is offline.
const OFFLINE_NOTE =
  "The website is offline: an admin closed it in the panel. Visitors do not see this release until an admin puts the website online there.";

function describeReplaced(replaced: ReplacedData): string {
  if (replaced === null) return "";
  if (replaced.kind === "backup") return ` The data it replaced is in ${replaced.name}.`;
  return ` The data it replaced could not be backed up. Its files are kept in ${replaced.path}.`;
}

export function createDeployer(deps: DeployerDeps): PanelOperations {
  const { pipeline } = deps;
  const { paths, clock, state } = pipeline;
  let resettingDev = false;
  // Set while a deploy or a rollback holds the lock.
  let cancellation: AbortController | null = null;

  // Stopped from the panel. Nothing but an explicit start turns such a preview on again.
  const previewStopped = () => deps.preview.status().state === "stopped";

  function withOfflineNote(message: string): string {
    return deps.website.state() === "offline" ? `${message} ${OFFLINE_NOTE}` : message;
  }

  function acquire(operation: LockHolder["operation"], by: string) {
    const since = clock.now().toISOString();
    return deps.lock.tryAcquire({ operation, by, since });
  }

  function acquireCancellable(operation: "deploy" | "rollback", by: string) {
    const unlock = acquire(operation, by);
    if (unlock === null) return null;

    const controller = new AbortController();
    cancellation = controller;
    const release = () => {
      cancellation = null;
      unlock();
    };
    return { signal: controller.signal, release };
  }

  function busyMessage(): string {
    const holder = deps.lock.holder();
    return holder === null ? "Another operation is running. Try again." : lockedMessage(holder);
  }

  async function requestApproval(caller: string, emit: Emit, signal: AbortSignal): Promise<void> {
    const sha = await resolveMain(pipeline, signal);
    await assertCleanTree(pipeline, signal);

    const current = await state.read();
    if (activeRelease(current)?.id === sha) {
      const message = `Release ${sha} is already active. Commit a change to main before deploying.`;
      emit({
        type: "error",
        step: null,
        message,
        hint: "Run 'obrador status' to see the active release.",
      });
      return;
    }

    // Imported now so the panel can show the diff without touching the workspace.
    await pipeline.mirror.importCommit(sha);
    const requestedAt = clock.now().toISOString();
    await state.update((value) =>
      withPending(value, { release: sha, requestedAt, requestedBy: caller }),
    );

    const message = `Release ${sha} waits for approval. An admin approves it at ${publicUrl(deps.agentHost, "/_obrador/approvals")}; 'obrador status' shows when it is live.`;
    emit({ type: "done", release: sha, pending: true, message });
  }

  // A linked browser had a pairing link, whether or not the panel created it.
  async function completePairingStep(): Promise<void> {
    const current = await state.read();
    if (current.onboarding.pairingLinkCreated) return;
    await state.update((value) => withOnboarding(value, { pairingLinkCreated: true }));
  }

  async function pairingLink(baseUrl: string): Promise<PairingResult> {
    const result = await deps.createPairingLink(baseUrl);
    if (result.kind === "link") await completePairingStep();
    return result;
  }

  // The dev database belongs to the agent, so every step here runs as `agent`.
  async function rebuildDevDatabase(): Promise<string | null> {
    const env = await pipeline.childEnv.dev();
    const databaseFiles = [paths.devDb, ...sidecarFiles(paths.devDb)];
    const commands: Array<[string, string, string[]]> = [
      ["rm", "rm", ["-f", "--", ...databaseFiles]],
      ["bun run db:migrate", "bun", ["run", "db:migrate"]],
      ["bun run db:seed", "bun", ["run", "db:seed"]],
    ];

    for (const [label, command, args] of commands) {
      const result = await pipeline.runner.run({
        user: "agent",
        command,
        args,
        cwd: paths.workspace,
        env,
        onOutput: (chunk) => deps.previewLog.write(chunk),
      });
      if (result.code !== 0) return `'${label}' failed with code ${result.code}.`;
    }
    return null;
  }

  async function changeVariables(
    kind: EnvKind,
    change: (env: AppEnv) => AppEnv,
    summary: string,
  ): Promise<Result> {
    const current = await deps.readUserVariables();
    await deps.saveUserVariables(change(current));
    if (kind === "dev" && !previewStopped()) await deps.preview.restart();

    const effect =
      kind === "dev"
        ? "The preview uses the new value."
        : "It applies when a release starts: on the next deploy, rollback or restart.";
    return { ok: true, message: `${summary} ${effect}` };
  }

  return {
    async deploy(caller, emit) {
      const held = acquireCancellable("deploy", caller);
      if (held === null) {
        emit({ type: "error", step: null, message: busyMessage(), hint: "Run 'obrador status'." });
        return;
      }

      const report: Emit = (event) => {
        const published = event.type === "done" && !event.pending;
        emit(published ? { ...event, message: withOfflineNote(event.message) } : event);
      };

      try {
        // Read for every request, so a change in the panel applies to the next deploy.
        const current = await state.read();
        const mode = effectiveDeployMode(current, deps.initialDeployMode);
        if (mode === "approve") await requestApproval(caller, emit, held.signal);
        else await runDeploy(pipeline, { caller, signal: held.signal }, report);
      } catch (error) {
        const message = errorMessage(error);
        log.error("Deploy requested by {caller} failed: {message}", { caller, message });
        const step = error instanceof StepError ? error.step : null;
        emit({ type: "error", step, message, hint: failureHint(step) });
      } finally {
        held.release();
      }
    },

    async approve(release, actor) {
      const current = await state.read();
      const pending = current.pending.find((entry) => entry.release === release);
      if (pending === undefined)
        return { ok: false, message: "That request is no longer pending." };

      const held = acquireCancellable("deploy", actor);
      if (held === null) return { ok: false, message: busyMessage() };

      log.info("Deploy of {release} approved by {actor}", { release, actor });
      const caller = `${pending.requestedBy}, approved by ${actor}`;
      const { requestedAt } = pending;
      const request = { caller, sha: release, requestedAt, signal: held.signal };
      const finished = runDeploy(pipeline, request, () => undefined).finally(held.release);
      return { ok: true, finished };
    },

    async reject(release, actor) {
      await state.update((value) => withoutPending(value, release));
      log.info("Deploy of {release} rejected by {actor}", { release, actor });
      return { ok: true, message: `Request for ${release} rejected.` };
    },

    async approvalDiff(release) {
      const current = await state.read();
      const active = activeRelease(current);
      return pipeline.mirror.diff(active?.id ?? null, release);
    },

    async status() {
      const current = await state.read();
      return {
        deployMode: effectiveDeployMode(current, deps.initialDeployMode),
        active: activeRelease(current) ?? null,
        releases: current.releases,
        lastDeploy: current.lastDeploy,
        running: deps.lock.holder(),
        pending: current.pending,
        preview: deps.preview.status(),
        agent: deps.agent.state(),
        website: deps.website.state(),
      };
    },

    async logs(query) {
      if (query.kind === "preview") {
        const lines = await readTail(paths.previewLog, query.tail);
        return { ok: true, kind: "preview", release: null, lines };
      }

      const current = await state.read();
      const fallback =
        query.kind === "deploy" ? current.lastDeploy?.release : activeRelease(current)?.id;
      const release = query.release ?? fallback;
      if (release === undefined) {
        return {
          ok: false,
          message: `There is no ${query.kind} log yet. Run 'obrador deploy' first.`,
        };
      }
      if (!isReleaseId(release)) {
        return { ok: false, message: "A release id is 'seed' or a full 40-character commit SHA." };
      }

      const directory = query.kind === "deploy" ? paths.deployLogs : paths.releaseLogs;
      const lines = await readTail(join(directory, `${release}.log`), query.tail);
      return { ok: true, kind: query.kind, release, lines };
    },

    async rollback(release, caller) {
      const held = acquireCancellable("rollback", caller);
      if (held === null) return { ok: false, message: busyMessage() };

      try {
        const outcome = await runRollback(pipeline, { release, caller, signal: held.signal });
        if (!outcome.ok) return outcome;
        return {
          ok: true,
          message: withOfflineNote(
            `Release ${outcome.release} is live again. No data was changed.`,
          ),
        };
      } finally {
        held.release();
      }
    },

    async restartPreview() {
      if (!deps.preview.enabled) return PREVIEW_OFF;

      if (previewStopped()) {
        await rm(paths.previewStopFile, { force: true });
        deps.preview.start();
      } else {
        await deps.preview.restart();
      }

      if (deps.preview.status().state === "sleeping") {
        return { ok: true, message: "The preview is ready. It starts when it is opened." };
      }
      return {
        ok: true,
        message: "The preview is restarting. 'obrador logs --preview' shows its output.",
      };
    },

    async testAccounts() {
      if (!deps.preview.enabled) return PREVIEW_OFF;
      return deps.testAccounts.read();
    },

    async resetTestAccounts(caller) {
      if (!deps.preview.enabled) return PREVIEW_OFF;

      log.info("Accounts of the preview reset by {caller}", { caller });
      return deps.testAccounts.reset();
    },

    async resetDevDatabase() {
      if (resettingDev) {
        return { ok: false, message: "A reset of the development database is already running." };
      }
      resettingDev = true;

      try {
        const stopped = previewStopped();
        await deps.preview.stop();
        const failure = await rebuildDevDatabase().catch(errorMessage);
        if (!stopped) deps.preview.start();
        if (failure !== null) {
          return {
            ok: false,
            message: `${failure} Run 'obrador logs --preview' to read the output.`,
          };
        }
        return {
          ok: true,
          message: "The development database was recreated, migrated and seeded.",
        };
      } finally {
        resettingDev = false;
      }
    },

    async env() {
      const prod = await deps.appEnv.load("prod");
      const dev = await deps.appEnv.load("dev");
      return { prod: { names: Object.keys(prod).sort() }, dev: { variables: dev } };
    },

    userVariables: () => deps.readUserVariables(),

    async setVariable(kind, name, value, actor) {
      const problem = validateVariable(name, value);
      if (problem !== null) return { ok: false, message: problem };

      log.info("Variable {name} ({kind}) set by {actor}", { name, kind, actor });
      return changeVariables(kind, (env) => withVariable(env, kind, name, value), `${name} saved.`);
    },

    async deleteVariable(kind, name, actor) {
      log.info("Variable {name} ({kind}) deleted by {actor}", { name, kind, actor });
      return changeVariables(kind, (env) => withoutVariable(env, kind, name), `${name} deleted.`);
    },

    async restartRelease(actor) {
      // A restore replaces the database while no release runs.
      const unlock = acquire("restart of the website", actor);
      if (unlock === null) return { ok: false, message: busyMessage() };

      try {
        const current = await installedCurrent(pipeline);
        if (current === null) return { ok: false, message: "No release is active." };

        log.info("Release {release} restarted by {actor}", { release: current, actor });
        await serveRelease(pipeline, current);
        return {
          ok: true,
          message: "The active release is restarting with the current variables.",
        };
      } catch (error) {
        const message = errorMessage(error);
        log.error("The active release could not be restarted: {message}", { message });
        return { ok: false, message: `The active release could not be restarted: ${message}` };
      } finally {
        unlock();
      }
    },

    async cancelRunning(actor) {
      if (cancellation === null) {
        return { ok: false, message: "No deploy or rollback is running." };
      }

      log.info("Running operation cancelled by {actor}", { actor });
      cancellation.abort(new Error(`Cancelled by ${actor}.`));
      return {
        ok: true,
        message:
          "Cancelling. The version on your website stays unless the new one is already live.",
      };
    },

    async stopPreview(actor) {
      if (!deps.preview.enabled) return PREVIEW_OFF;

      log.info("Preview stopped by {actor}", { actor });
      // Stored on disk, so the preview stays stopped after the deployer or the container restarts.
      await writeFileAtomic(paths.previewStopFile, "", { mode: 0o600 });
      await deps.preview.stop();
      return { ok: true, message: "The preview is stopped until it is started again." };
    },

    async startPreview(actor) {
      if (!deps.preview.enabled) return PREVIEW_OFF;

      log.info("Preview started by {actor}", { actor });
      await rm(paths.previewStopFile, { force: true });
      deps.preview.start();
      return { ok: true, message: "The preview is available again." };
    },

    async stopAgent(actor) {
      if (deps.agent.state() === "stopped") {
        return { ok: true, message: "The agent is already stopped." };
      }
      if (resettingDev) {
        return {
          ok: false,
          message: "A reset of the development database is running. Try again when it ends.",
        };
      }
      // Builds run as user `agent`, so the agent cannot stop while a deploy runs.
      const unlock = acquire("stop of the agent", actor);
      if (unlock === null) return { ok: false, message: busyMessage() };

      log.info("Agent stopped by {actor}", { actor });
      try {
        // The preview's dev server also runs as `agent`. Stopped first, it is not restarted
        // as if it had crashed.
        const stopped = previewStopped();
        await deps.preview.stop();
        await deps.agent.stop();
        await pipeline.proxy.refresh();
        if (!stopped) deps.preview.start();
      } finally {
        unlock();
      }
      return {
        ok: true,
        message: "The agent is stopped. Its tasks ended, and it stays off until you start it.",
      };
    },

    async startAgent(actor) {
      log.info("Agent started by {actor}", { actor });
      await deps.agent.start();
      await pipeline.proxy.refresh();
      return { ok: true, message: "The agent is starting. It answers in a few seconds." };
    },

    websiteState: () => deps.website.state(),

    // Neither of the two takes the lock: an admin can close the website at once, also while a
    // deploy or a restore runs.
    async takeWebsiteOffline(actor) {
      log.info("Website taken offline by {actor}", { actor });
      await deps.website.takeOffline();
      await pipeline.proxy.refresh();
      return {
        ok: true,
        message: "The website is offline. Visitors see a closed page until you put it online.",
      };
    },

    async putWebsiteOnline(actor) {
      log.info("Website put online by {actor}", { actor });
      await deps.website.putOnline();
      await pipeline.proxy.refresh();
      return { ok: true, message: "The website is online again. It answers in a few seconds." };
    },

    backups: () => listBackups(paths.backups),
    backupFailures: deps.backupFailures,
    mediaUsage: async () => readMediaUsage(paths.mediaProdDb),
    memory: () => deps.readMemory(deps.preview.status().pid),

    async restoreBackup(name, actor) {
      const file = join(paths.backups, name);
      if (!isRestorable(name) || !existsSync(file)) {
        return {
          ok: false,
          message: "That backup cannot be restored into the production database.",
        };
      }

      const unlock = acquire("restore", actor);
      if (unlock === null) return { ok: false, message: busyMessage() };

      log.warn("Restore of {name} into production started by {actor}", { name, actor });
      try {
        const replaced = await restoreProduction(pipeline, file);
        const restored = `The production database now holds the data of ${name}.`;
        return { ok: true, message: `${restored}${describeReplaced(replaced)}` };
      } catch (error) {
        const message = errorMessage(error);
        log.error("Restore of {name} failed: {message}", { name, message });
        return { ok: false, message: `The restore failed: ${message}` };
      } finally {
        unlock();
      }
    },

    pairingLink,

    async openAgent(baseUrl, cookies) {
      if (deps.agent.state() === "stopped") {
        return { kind: "unavailable", message: "The agent is off. Start it to open it." };
      }

      const link = await deps.readBrowserLink(cookies);
      if (link === "unreachable") {
        return {
          kind: "unavailable",
          message: "The agent does not answer yet. Try again in a few seconds.",
        };
      }
      if (link === "linked") {
        await completePairingStep();
        return { kind: "open", url: `${baseUrl}/` };
      }

      const pairing = await pairingLink(baseUrl);
      if (pairing.kind === "link") return { kind: "open", url: pairing.url };
      return {
        kind: "unavailable",
        message: `This browser could not be linked to the agent. T3 Code printed: ${pairing.output}`,
      };
    },

    // It takes no lock: a commit never changes, so a deploy can run meanwhile.
    async downloadCode(actor) {
      log.info("Download of the code requested by {actor}", { actor });
      try {
        const archive = await createSourceArchive(pipeline, deps.projectName);
        return { kind: "archive", ...archive };
      } catch (error) {
        const message = errorMessage(error);
        log.error("Download of the code failed: {message}", { message });
        return { kind: "unavailable", message: `The code could not be downloaded: ${message}` };
      }
    },

    async onboarding() {
      const current = await state.read();
      return describeOnboarding(current, {
        modelCredentialConfigured: deps.modelCredentialConfigured,
      });
    },

    async setOnboardingVisibility(visibility, actor) {
      await state.update((value) => withOnboarding(value, { visibility }));
      log.info("Getting started block set to {visibility} by {actor}", { visibility, actor });
      const message =
        visibility === "hidden"
          ? "The getting started steps are hidden. The link on this page shows them again."
          : "The getting started steps are shown again.";
      return { ok: true, message };
    },

    async confirmModelCredential(actor) {
      await state.update((value) => withOnboarding(value, { modelCredentialConfirmed: true }));
      log.info("Model credential step marked as done by {actor}", { actor });
      return { ok: true, message: "Marked: the agent has a model credential." };
    },

    async setDeployMode(mode, actor) {
      const before = await state.read();
      const previous = effectiveDeployMode(before, deps.initialDeployMode);
      await state.update((value) => withDeployMode(value, mode));
      log.warn("Deploy mode changed from {previous} to {mode} by {actor}", {
        previous,
        mode,
        actor,
      });

      const waiting = before.pending.length;
      const kept =
        waiting === 0
          ? ""
          : ` ${waiting} request(s) still wait for approval; nothing was published.`;
      const message =
        mode === "approve"
          ? "Deploys now wait for an admin's approval. A deploy that is already running continues."
          : `The agent now publishes without review.${kept}`;
      return { ok: true, message };
    },
  };
}
