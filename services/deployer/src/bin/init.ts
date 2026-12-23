import { mkdir } from "node:fs/promises";
import { readAppEnv, renderEnvFile } from "@/app-env.ts";
import { type Config, loadConfigOrExit } from "@/config.ts";
import { ensureSecrets } from "@/db/secrets.ts";
import { ensureDirectories, fileUrl } from "@/db/sqlite.ts";
import { renderEnvFiles, resolveEnvFileGroups } from "@/env-files.ts";
import { writeFileAtomic } from "@/files.ts";
import { errorMessage, moduleLogger, setupLogging } from "@/logging.ts";

// Runs once per boot, before the services, as user `obrador`. Every step is safe to repeat.

const log = moduleLogger("init");

async function createDirectories(config: Config): Promise<void> {
  const { paths } = config;
  const privateDirs = [
    paths.state,
    paths.secrets,
    paths.backups,
    paths.deployLogs,
    paths.releaseLogs,
  ];
  for (const directory of privateDirs) await mkdir(directory, { recursive: true, mode: 0o700 });
  await ensureDirectories([paths.releases, paths.envDir]);

  // In the appliance the root init script creates the database directories with their owners.
  // On one development machine there is nobody else to do it.
  if (config.userSwitch === "none") {
    await ensureDirectories([paths.authDbDir, paths.prodDbDir, paths.devDbDir]);
  }
}

async function main(): Promise<void> {
  const config = loadConfigOrExit();
  await setupLogging();
  const { paths } = config;
  await createDirectories(config);

  const secrets = await ensureSecrets(paths.secretsFile);
  // A secret from the environment wins over the generated one.
  const authEnv = renderEnvFile({
    AUTH_DATABASE_URL: fileUrl(paths.authDb),
    AUTH_SECRET: config.authSecret ?? secrets.authSecret,
    ...(config.previewHost === undefined
      ? {}
      : {
          AUTH_PREVIEW_DATABASE_URL: fileUrl(paths.authPreviewDb),
          AUTH_PREVIEW_SOCKET: paths.authSocket,
        }),
  });
  await writeFileAtomic(paths.authEnvFile, authEnv, { mode: 0o600 });

  const user = await readAppEnv(paths.appEnvFile);
  const groups = await resolveEnvFileGroups(config.userSwitch);
  await renderEnvFiles(config, user, groups);
  log.info("Secrets and environment files are written");
}

main().catch((error) => {
  process.stderr.write(`Obrador init failed: ${errorMessage(error)}\n`);
  process.exit(1);
});
