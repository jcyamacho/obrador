import { join } from "node:path";
import { z } from "zod";

const host = z
  .string()
  .regex(
    /^[a-z0-9]([a-z0-9.-]*[a-z0-9])?(:[0-9]{1,5})?$/i,
    "must be a host name, optionally followed by :port",
  );

const envSchema = z.object({
  APP_HOST: host,
  AGENT_HOST: host,
  PREVIEW_HOST: host.optional(),
  SITE_NAME: z.string().trim().min(1).optional(),
  // Minutes without an open connection after which the preview stops. 0 keeps it running.
  PREVIEW_IDLE_MINUTES: z.coerce.number().int().min(0).default(15),
  DEPLOY_MODE: z.enum(["auto", "approve"]).default("auto"),
  AGENT_GATE: z.enum(["session", "pairing"]).default("session"),
  RELEASES_KEEP: z.coerce.number().int().min(1).default(5),
  DEPLOY_HEALTH_TIMEOUT: z.coerce.number().int().min(1).default(60),
  TLS_MODE: z.enum(["off", "acme"]).default("off"),
  GIT_REMOTE_URL: z.string().optional(),
  GIT_REMOTE_TOKEN: z.string().optional(),
  AUTH_SECRET: z.string().optional(),
  OBRADOR_DATA_DIR: z.string().default("/data"),
  OBRADOR_RUN_DIR: z.string().default("/run/obrador"),
  OBRADOR_SEED_RELEASE_DIR: z.string().default("/opt/obrador/seed-release"),
  OBRADOR_USER_SWITCH: z.enum(["sudo", "none"]).default("sudo"),
  OBRADOR_T3_BIN: z.string().default("t3"),
  // Set to 1 by the service script when the appliance has a model credential. The deployer
  // never receives the credential itself.
  OBRADOR_MODEL_CREDENTIAL: z.enum(["0", "1"]).default("0"),
  DEPLOYER_PORT: z.coerce.number().int().min(1).max(65535).default(4200),
});

export type Paths = {
  dataDir: string;
  workspace: string;
  agentHome: string;
  builds: string;
  releases: string;
  current: string;
  state: string;
  stateFile: string;
  appEnvFile: string;
  lockFile: string;
  previewLockHash: string;
  // Exists while an admin has stopped the preview in the panel.
  previewStopFile: string;
  // Exists while an admin has stopped the agent. The image's T3 Code service reads it too.
  agentStopFile: string;
  websiteOfflineFile: string;
  mirror: string;
  secrets: string;
  secretsFile: string;
  authEnvFile: string;
  envDir: string;
  prodEnvFile: string;
  devEnvFile: string;
  authDbDir: string;
  authDb: string;
  // The accounts of the preview, and where the auth server answers about them.
  authPreviewDb: string;
  authSocket: string;
  prodDbDir: string;
  prodDb: string;
  devDbDir: string;
  devDb: string;
  mediaDir: string;
  mediaProdDb: string;
  backups: string;
  dailyBackups: string;
  deployLogs: string;
  releaseLogs: string;
  previewLog: string;
  runDir: string;
  socket: string;
  traefikDir: string;
  dynamicFile: string;
  seedRelease: string;
};

export type Config = {
  appHost: string;
  agentHost: string;
  previewHost: string | undefined;
  siteName: string | undefined;
  previewIdleMinutes: number;
  deployMode: "auto" | "approve";
  agentGate: "session" | "pairing";
  releasesKeep: number;
  healthTimeoutSeconds: number;
  tlsMode: "off" | "acme";
  gitRemoteUrl: string | undefined;
  gitRemoteToken: string | undefined;
  authSecret: string | undefined;
  userSwitch: "sudo" | "none";
  t3Bin: string;
  modelCredentialConfigured: boolean;
  deployerPort: number;
  paths: Paths;
};

export type ConfigResult = { ok: true; config: Config } | { ok: false; message: string };

export function resolvePaths(dataDir: string, runDir: string, seedRelease: string): Paths {
  const state = join(dataDir, "state");
  const secrets = join(dataDir, "secrets");
  const envDir = join(dataDir, "env");
  const backups = join(dataDir, "backups");
  const logs = join(dataDir, "logs");
  const traefikDir = join(runDir, "traefik");
  const authDbDir = join(dataDir, "db", "auth");
  const prodDbDir = join(dataDir, "db", "prod");
  const devDbDir = join(dataDir, "db", "dev");

  return {
    dataDir,
    workspace: join(dataDir, "workspace"),
    agentHome: join(dataDir, "agent"),
    builds: join(dataDir, "builds"),
    releases: join(dataDir, "releases"),
    current: join(dataDir, "current"),
    state,
    stateFile: join(state, "releases.json"),
    appEnvFile: join(state, "app-env.json"),
    lockFile: join(state, "deploy.lock"),
    previewLockHash: join(state, "preview-lockfile.sha256"),
    previewStopFile: join(state, "preview-stopped"),
    agentStopFile: join(state, "agent-stopped"),
    websiteOfflineFile: join(state, "website-offline"),
    mirror: join(state, "mirror.git"),
    secrets,
    secretsFile: join(secrets, "secrets.json"),
    authEnvFile: join(secrets, "auth.env"),
    envDir,
    prodEnvFile: join(envDir, "app.prod.env"),
    devEnvFile: join(envDir, "app.dev.env"),
    authDbDir,
    authDb: join(authDbDir, "auth.db"),
    authPreviewDb: join(authDbDir, "preview.db"),
    authSocket: join(runDir, "auth", "auth.sock"),
    prodDbDir,
    prodDb: join(prodDbDir, "app.db"),
    devDbDir,
    devDb: join(devDbDir, "app.db"),
    mediaDir: join(dataDir, "media"),
    mediaProdDb: join(dataDir, "media", "prod", "media.db"),
    backups,
    dailyBackups: join(backups, "daily"),
    deployLogs: join(logs, "deploys"),
    releaseLogs: join(logs, "releases"),
    previewLog: join(logs, "preview.log"),
    runDir,
    socket: join(runDir, "deployer.sock"),
    traefikDir,
    dynamicFile: join(traefikDir, "dynamic.yml"),
    seedRelease,
  };
}

function withoutEmptyValues(env: Record<string, string | undefined>): Record<string, string> {
  const entries = Object.entries(env).filter(
    (entry): entry is [string, string] => entry[1] !== undefined && entry[1] !== "",
  );
  return Object.fromEntries(entries);
}

function duplicateHosts(hosts: Array<[string, string | undefined]>): string[] {
  const seen = new Map<string, string>();
  const problems: string[] = [];

  for (const [name, value] of hosts) {
    if (value === undefined) continue;
    const key = value.toLowerCase();
    const other = seen.get(key);
    if (other !== undefined) problems.push(`${name}: must differ from ${other}`);
    seen.set(key, name);
  }

  return problems;
}

export function parseConfig(rawEnv: Record<string, string | undefined>): ConfigResult {
  const env = withoutEmptyValues(rawEnv);
  const parsed = envSchema.safeParse(env);

  if (!parsed.success) {
    const problems = parsed.error.issues.map((issue) => {
      const name = String(issue.path[0] ?? "environment");
      const reason = env[name] === undefined ? "is required but not set" : issue.message;
      return `${name}: ${reason}`;
    });
    return { ok: false, message: describeProblems(problems) };
  }

  const values = parsed.data;
  const duplicates = duplicateHosts([
    ["APP_HOST", values.APP_HOST],
    ["AGENT_HOST", values.AGENT_HOST],
    ["PREVIEW_HOST", values.PREVIEW_HOST],
  ]);
  if (duplicates.length > 0) return { ok: false, message: describeProblems(duplicates) };

  const config: Config = {
    appHost: values.APP_HOST,
    agentHost: values.AGENT_HOST,
    previewHost: values.PREVIEW_HOST,
    siteName: values.SITE_NAME,
    previewIdleMinutes: values.PREVIEW_IDLE_MINUTES,
    deployMode: values.DEPLOY_MODE,
    agentGate: values.AGENT_GATE,
    releasesKeep: values.RELEASES_KEEP,
    healthTimeoutSeconds: values.DEPLOY_HEALTH_TIMEOUT,
    tlsMode: values.TLS_MODE,
    gitRemoteUrl: values.GIT_REMOTE_URL,
    gitRemoteToken: values.GIT_REMOTE_TOKEN,
    authSecret: values.AUTH_SECRET,
    userSwitch: values.OBRADOR_USER_SWITCH,
    t3Bin: values.OBRADOR_T3_BIN,
    modelCredentialConfigured: values.OBRADOR_MODEL_CREDENTIAL === "1",
    deployerPort: values.DEPLOYER_PORT,
    paths: resolvePaths(
      values.OBRADOR_DATA_DIR,
      values.OBRADOR_RUN_DIR,
      values.OBRADOR_SEED_RELEASE_DIR,
    ),
  };
  return { ok: true, config };
}

function describeProblems(problems: string[]): string {
  const lines = problems.map((problem) => `  ${problem}`);
  return ["Invalid deployer environment:", ...lines].join("\n");
}

export function loadConfigOrExit(): Config {
  const result = parseConfig(process.env);
  if (result.ok) return result.config;

  process.stderr.write(`${result.message}\n`);
  process.exit(1);
}

export function hostWithoutPort(hostValue: string): string {
  return hostValue.replace(/:[0-9]+$/, "");
}
