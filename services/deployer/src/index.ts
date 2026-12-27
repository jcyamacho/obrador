import { randomBytes } from "node:crypto";
import { chmodSync, chownSync, existsSync, mkdirSync, rmSync } from "node:fs";
import { connect as connectSocket } from "node:net";
import { join } from "node:path";
import { createSocketHandler } from "./api/router.ts";
import { createFileAppEnvSource, readAppEnv, writeAppEnv } from "./app-env.ts";
import { createTestAccounts } from "./auth/test-accounts.ts";
import { boot } from "./boot.ts";
import { type Config, loadConfigOrExit } from "./config.ts";
import { backupDatabase } from "./db/backup.ts";
import { type BackupSource, createDailyBackups } from "./db/daily-backups.ts";
import { createProdDatabase, type ReplacedData } from "./db/prod.ts";
import { ensureDirectories } from "./db/sqlite.ts";
import { createDeployer } from "./deployer.ts";
import { renderEnvFiles, resolveEnvFileGroups } from "./env-files.ts";
import { lookupGroupId } from "./files.ts";
import { createGitMirror } from "./git/mirror.ts";
import { errorMessage, moduleLogger, setupLogging } from "./logging.ts";
import { createRotatingLog } from "./logs.ts";
import { createPanelHandler } from "./panel/handler.ts";
import type { PipelineDeps } from "./pipeline/context.ts";
import { probeHealth } from "./pipeline/health.ts";
import { projectName } from "./pipeline/source-archive.ts";
import { createAgent } from "./process/agent.ts";
import { createChildEnv } from "./process/child-env.ts";
import { readPartsMemory } from "./process/memory.ts";
import { createPreview } from "./process/preview.ts";
import { createReleaseProcesses } from "./process/releases.ts";
import { createProcessRunner } from "./process/runner.ts";
import { createProxy } from "./proxy/traefik.ts";
import { activeRelease, createDeployLock, createFileStateStore } from "./state.ts";
import { createPairingLink } from "./t3/pairing.ts";
import { readBrowserLink } from "./t3/session.ts";
import { createWebsite } from "./website.ts";

const log = moduleLogger("main");
const HOUR_MS = 60 * 60 * 1000;
const DAILY_BACKUPS_KEEP = 7;
const DEFAULT_PATH = "/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin";

// What both servers pass to `Bun.serve`. No request of the deployer carries more than a short
// form or a small JSON document. A deploy, a rollback or a restore can run for minutes without
// sending a byte, so a connection is never closed for being idle.
const SERVER_LIMITS = { maxRequestBodySize: 1024 * 1024, idleTimeout: 0 } as const;

function portInUse(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = connectSocket({ port, host: "127.0.0.1" });
    const finish = (busy: boolean) => {
      socket.destroy();
      resolve(busy);
    };
    socket.setTimeout(500, () => finish(false));
    socket.once("connect", () => finish(true));
    socket.once("error", () => finish(false));
  });
}

async function serveOnSocket(
  handler: (request: Request) => Promise<Response>,
  config: Config,
): Promise<Bun.Server<undefined>> {
  const { socket, runDir } = config.paths;
  mkdirSync(runDir, { recursive: true });
  rmSync(socket, { force: true });
  const server = Bun.serve({ ...SERVER_LIMITS, unix: socket, fetch: handler });

  // Until this point the socket is writable by `obrador` only, so nobody else can connect.
  if (config.userSwitch === "sudo") {
    const agentGroup = await lookupGroupId("agent");
    chownSync(socket, -1, agentGroup);
  }
  chmodSync(socket, 0o660);
  return server;
}

async function main(): Promise<void> {
  const config = loadConfigOrExit();
  // Children inherit the umask: builds and the preview need files that user `app` and group
  // members can read. Every sensitive file the deployer writes gets its mode explicitly.
  process.umask(0o022);
  await setupLogging();

  const { paths } = config;
  const searchPath = process.env.PATH ?? DEFAULT_PATH;
  if (!existsSync(paths.prodEnvFile) || !existsSync(paths.devEnvFile)) {
    throw new Error(
      `The app environment files are missing in ${paths.envDir}. Run src/bin/init.ts before starting the deployer.`,
    );
  }
  if (config.userSwitch === "none") {
    await ensureDirectories([paths.authDbDir, paths.prodDbDir, paths.devDbDir]);
  }
  const envGroups = await resolveEnvFileGroups(config.userSwitch);

  const runner = createProcessRunner({ userSwitch: config.userSwitch, path: searchPath });
  const appEnv = createFileAppEnvSource({ prod: paths.prodEnvFile, dev: paths.devEnvFile });
  const childEnv = createChildEnv(
    { path: searchPath, agentHome: paths.agentHome, obradorHome: paths.state },
    appEnv,
  );

  // Generated on every start and kept in memory: only the Traefik config file carries it.
  const panelToken = randomBytes(32).toString("hex");
  const state = createFileStateStore(paths.stateFile);
  const storedMode = (await state.read()).deployMode;
  if (storedMode !== null && storedMode !== config.deployMode) {
    log.info(
      "DEPLOY_MODE={variable} has no effect: an admin set the deploy mode to {stored} in the panel, and that choice is kept",
      { variable: config.deployMode, stored: storedMode },
    );
  }
  const lock = createDeployLock(paths.lockFile);
  const agent = createAgent({
    stopFile: paths.agentStopFile,
    signalAll: (signal) => runner.stopAllOf("agent", signal),
    anyAlive: () => runner.hasProcessesOf("agent"),
  });
  const website = createWebsite(paths.websiteOfflineFile);
  const proxy = createProxy(
    paths.dynamicFile,
    {
      appHost: config.appHost,
      agentHost: config.agentHost,
      previewHost: config.previewHost,
      agentGate: config.agentGate,
      tlsMode: config.tlsMode,
      deployerPort: config.deployerPort,
      panelToken,
    },
    () => ({
      agentStopped: agent.state() === "stopped",
      websiteOffline: website.state() === "offline",
    }),
  );
  const releases = createReleaseProcesses({
    runner,
    releasesDir: paths.releases,
    childEnv,
    logFor: (id) => createRotatingLog(join(paths.releaseLogs, `${id}.log`)),
  });
  const previewLog = createRotatingLog(paths.previewLog);
  const preview = createPreview({
    enabled: config.previewHost !== undefined,
    idleMs: config.previewIdleMinutes * 60_000,
    runner,
    workspace: paths.workspace,
    lockHashFile: paths.previewLockHash,
    childEnv,
    log: previewLog,
  });
  const mirror = createGitMirror({
    runner,
    childEnv,
    workspace: paths.workspace,
    builds: paths.builds,
    mirror: paths.mirror,
    remote:
      config.gitRemoteUrl === undefined
        ? null
        : { url: config.gitRemoteUrl, token: config.gitRemoteToken },
  });

  const database = createProdDatabase({
    database: paths.prodDb,
    backupsDir: paths.backups,
    runner,
    childEnv,
  });
  const pipeline: PipelineDeps = {
    paths,
    releasesKeep: config.releasesKeep,
    healthTimeoutSeconds: config.healthTimeoutSeconds,
    pushEnabled: config.gitRemoteUrl !== undefined,
    runner,
    childEnv,
    database,
    releases,
    proxy,
    state,
    probe: probeHealth,
    portInUse,
    mirror,
    clock: {
      now: () => new Date(),
      sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
    },
    openDeployLog: (id) => createRotatingLog(join(paths.deployLogs, `${id}.log`)),
  };

  async function restoreProdDatabase(backup: string): Promise<ReplacedData> {
    const current = await state.read();
    const active = activeRelease(current);
    return database.restore({
      backup,
      now: new Date(),
      stopReleases: async () => {
        await releases.stopAll();
        // Also what a release started by itself and left running.
        await runner.stopAllOf("app");
      },
      startRelease: async () => {
        if (active?.port != null) await releases.start(active.id, active.port);
      },
    });
  }

  const ownDatabase = (file: string): BackupSource => ({
    file,
    backup: (target) => backupDatabase(file, target),
  });
  const dailyBackups = createDailyBackups({
    backupsDir: paths.backups,
    sources: {
      app_prod: { file: paths.prodDb, backup: (target) => database.backup(target) },
      auth: ownDatabase(paths.authDb),
      media_prod: ownDatabase(paths.mediaProdDb),
    },
    now: () => new Date(),
    keep: DAILY_BACKUPS_KEEP,
  });

  const deployer = createDeployer({
    pipeline,
    initialDeployMode: config.deployMode,
    agentHost: config.agentHost,
    projectName: projectName(config.siteName, config.appHost),
    lock,
    agent,
    website,
    preview,
    previewLog,
    testAccounts: createTestAccounts(paths.authSocket),
    appEnv,
    readUserVariables: () => readAppEnv(paths.appEnvFile),
    saveUserVariables: async (user) => {
      await writeAppEnv(paths.appEnvFile, user);
      await renderEnvFiles(config, user, envGroups);
    },
    restoreProdDatabase,
    backupFailures: dailyBackups.failures,
    modelCredentialConfigured: config.modelCredentialConfigured,
    // Without user switching every process belongs to one user, so the parts cannot be told apart.
    readMemory: async (previewGroup) =>
      config.userSwitch === "sudo" ? readPartsMemory(runner, searchPath, previewGroup) : null,
    createPairingLink: (baseUrl) =>
      createPairingLink(
        { runner, childEnv, t3Bin: config.t3Bin, agentHome: paths.agentHome },
        baseUrl,
      ),
    readBrowserLink: (cookies) => readBrowserLink(cookies),
  });

  // Written before anything else so that the auth and agent routes exist even if the app
  // cannot start.
  await proxy.apply(null);

  const panelHandler = createPanelHandler(deployer, {
    appHost: config.appHost,
    agentHost: config.agentHost,
    previewHost: config.previewHost,
    siteName: config.siteName,
    agentGate: config.agentGate,
    tlsMode: config.tlsMode,
    modelCredentialConfigured: config.modelCredentialConfigured,
    memoryByPart: config.userSwitch === "sudo",
    proxyToken: panelToken,
  });
  const socketServer = await serveOnSocket(createSocketHandler(deployer), config);
  const panelServer = Bun.serve({
    ...SERVER_LIMITS,
    hostname: "127.0.0.1",
    port: config.deployerPort,
    fetch: panelHandler,
  });
  log.info("Listening on {socket} and 127.0.0.1:{port}", {
    socket: paths.socket,
    port: config.deployerPort,
  });

  const backupTimer = setInterval(() => void dailyBackups.run(), HOUR_MS);

  let stopping = false;
  async function shutdown(signal: string): Promise<void> {
    if (stopping) return;
    stopping = true;
    log.info("Received {signal}; stopping the preview and the releases", { signal });
    clearInterval(backupTimer);
    void socketServer.stop();
    void panelServer.stop();
    await Promise.all([preview.stop(), releases.stopAll()]);
    rmSync(paths.socket, { force: true });
    process.exit(0);
  }
  process.on("SIGTERM", () => void shutdown("SIGTERM"));
  process.on("SIGINT", () => void shutdown("SIGINT"));

  await boot({ pipeline, seedRelease: paths.seedRelease, lockFile: paths.lockFile, preview });
  await dailyBackups.run();
}

main().catch((error) => {
  process.stderr.write(`The deployer could not start: ${errorMessage(error)}\n`);
  process.exit(1);
});
