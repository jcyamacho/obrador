import { type AppEnv, mergeVariables, systemVariables, writeEnvFile } from "./app-env.ts";
import type { Config } from "./config.ts";
import { fileUrl } from "./db/sqlite.ts";
import { lookupGroupId } from "./files.ts";

export type EnvFileGroups = { agent: number | undefined; app: number | undefined };

// With user switching, the dev file is readable by group `agent` and the prod file by group
// `app`. Without it (development on one machine) both stay private to the current user.
export async function resolveEnvFileGroups(userSwitch: "sudo" | "none"): Promise<EnvFileGroups> {
  if (userSwitch === "none") return { agent: undefined, app: undefined };
  const agent = await lookupGroupId("agent");
  const app = await lookupGroupId("app");
  return { agent, app };
}

function accessFor(gid: number | undefined): { mode: number; gid?: number } {
  return gid === undefined ? { mode: 0o600 } : { mode: 0o640, gid };
}

export async function renderEnvFiles(
  config: Config,
  user: AppEnv,
  groups: EnvFileGroups,
): Promise<void> {
  const installation = {
    appHost: config.appHost,
    agentHost: config.agentHost,
    previewHost: config.previewHost,
    siteName: config.siteName,
  };
  const prod = systemVariables("prod", {
    ...installation,
    databaseUrl: fileUrl(config.paths.prodDb),
  });
  const dev = systemVariables("dev", {
    ...installation,
    databaseUrl: fileUrl(config.paths.devDb),
  });

  await writeEnvFile(
    { file: config.paths.prodEnvFile, access: accessFor(groups.app) },
    mergeVariables(prod, user.prod),
  );
  await writeEnvFile(
    { file: config.paths.devEnvFile, access: accessFor(groups.agent) },
    mergeVariables(dev, user.dev),
  );
}
