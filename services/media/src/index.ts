import { type Env, EnvError, parseEnv } from "./env.ts";
import { MB } from "./limits.ts";
import { configureLogging, moduleLogger } from "./logging.ts";
import { createRouter } from "./http/router.ts";
import { createSessionLookup } from "./http/session.ts";
import { serveOptions } from "./server.ts";
import { volumeHasRoom } from "./storage/disk.ts";
import { newImageId } from "./storage/ids.ts";
import { purgeStore } from "./storage/purge.ts";
import { type OpenStore, openStore, STORE_NAMES } from "./storage/stores.ts";

const SHUTDOWN_GRACE_SECONDS = 5;
const PURGE_INTERVAL_MS = 24 * 60 * 60 * 1000;

const log = moduleLogger("server");

function readEnv(): Env | null {
  try {
    return parseEnv(process.env);
  } catch (error) {
    if (error instanceof EnvError) {
      // Logged as the message itself so the list of variables prints on separate lines.
      log.fatal(error.message);
      return null;
    }
    throw error;
  }
}

async function purgeAll(stores: readonly OpenStore[], names: readonly string[]): Promise<void> {
  for (const [index, store] of stores.entries()) {
    const name = names[index];
    try {
      const removed = await purgeStore(store.root, store.index, new Date());
      if (removed > 0) {
        log.info("Removed the files of {removed} deleted images from {store}", {
          removed,
          store: name,
        });
      }
    } catch (error) {
      log.error("Purging deleted images of {store} failed: {error}", { store: name, error });
    }
  }
}

async function start(env: Env): Promise<void> {
  const prod = await openStore(env.mediaDir, "prod");
  const dev = await openStore(env.mediaDir, "dev");
  const stores = [prod, dev];
  log.info("Media stores are ready in {mediaDir}", { mediaDir: env.mediaDir });
  log.info(
    "Limits: {maxFileMb} MB per file, {userQuotaMb} MB per user, {adminQuotaMb} MB per admin",
    {
      maxFileMb: env.limits.maxFileBytes / MB,
      userQuotaMb: env.limits.userQuotaBytes / MB,
      adminQuotaMb: env.limits.adminQuotaBytes / MB,
    },
  );

  const handle = createRouter({
    hosts: { app: env.appHost, preview: env.previewHost },
    stores: { prod, dev },
    lookUpSession: createSessionLookup(),
    limits: env.limits,
    now: () => new Date(),
    newId: newImageId,
    hasRoom: () => volumeHasRoom(env.mediaDir),
  });

  // Throws when the address cannot be bound, which ends the start like any other failure.
  const server = Bun.serve(serveOptions(env.port, env.limits.maxFileBytes, handle));
  log.info("Media server listening on http://{host}:{port}", {
    host: server.hostname,
    port: server.port,
  });

  await purgeAll(stores, STORE_NAMES);
  const purgeTimer = setInterval(() => void purgeAll(stores, STORE_NAMES), PURGE_INTERVAL_MS);

  let stopping = false;
  const stop = async (signal: string) => {
    if (stopping) {
      return;
    }
    stopping = true;
    log.info("Received {signal}, shutting down", { signal });
    clearInterval(purgeTimer);

    // Requests still open after the grace period are cut so that s6 is not kept waiting.
    const timer = setTimeout(() => {
      void server.stop(true);
    }, SHUTDOWN_GRACE_SECONDS * 1000);

    await server.stop();
    clearTimeout(timer);
    for (const store of stores) {
      store.close();
    }
    process.exit(0);
  };
  process.on("SIGTERM", () => void stop("SIGTERM"));
  process.on("SIGINT", () => void stop("SIGINT"));
}

await configureLogging();

const env = readEnv();
if (env === null) {
  process.exit(1);
}

try {
  await start(env);
} catch (error) {
  log.fatal("The media server could not start: {error}", { error });
  process.exit(1);
}
