import { hashPassword } from "better-auth/crypto";
import { sql } from "drizzle-orm";
import { bootstrapAdmin } from "./accounts/bootstrap.ts";
import { createMailer, type Mailer } from "./accounts/mail.ts";
import { findSessionUser } from "./accounts/session-user.ts";
import {
  ensureTestAccounts,
  readTestAccounts,
  resetTestAccounts,
} from "./accounts/test-accounts.ts";
import { createApp } from "./app.ts";
import { createAccounts, newId } from "./create-accounts.ts";
import { openDatabase } from "./db/client.ts";
import { runMigrations } from "./db/migrate.ts";
import { type Env, EnvError, parseEnv, type PreviewEnv } from "./env.ts";
import { configureLogging, moduleLogger } from "./logging.ts";
import { createTestAccountsApi } from "./preview/test-accounts.ts";
import { serveOnPrivateSocket, serveOptions } from "./server.ts";

const SHUTDOWN_GRACE_SECONDS = 5;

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

function openAuthDatabase(path: string, variable: string) {
  try {
    const opened = openDatabase(path);
    runMigrations(opened.sqlite, opened.db);
    return opened;
  } catch (error) {
    throw new Error(`Could not open the database file named by ${variable}`, { cause: error });
  }
}

/** The accounts that exist only in the preview, and the socket where the deployer reads them. */
async function startPreviewAccounts(preview: PreviewEnv, env: Env, mailer: Mailer | undefined) {
  const { sqlite, db } = openAuthDatabase(preview.databasePath, "AUTH_PREVIEW_DATABASE_URL");
  const testAccountsDeps = { previewDb: db, hashPassword, newId };

  const outcome = await ensureTestAccounts(testAccountsDeps);
  if (outcome === "created") {
    log.info("Created the test accounts of the preview");
  }

  const api = createTestAccountsApi({
    read: () => readTestAccounts(db),
    reset: () => resetTestAccounts(testAccountsDeps),
  });
  const socket = serveOnPrivateSocket(preview.socketPath, api.fetch);

  const accounts = createAccounts({
    db,
    scope: "preview",
    hosts: [preview.host],
    secret: preview.secret,
    defaults: { signupEnabled: false },
    env,
    mailer,
  });
  return { host: preview.host, accounts, sqlite, socket };
}

/**
 * The accounts of the preview hold nothing of value, so a failure there must not close the website,
 * the agent and the panel, which need this server too.
 */
async function tryPreviewAccounts(preview: PreviewEnv, env: Env, mailer: Mailer | undefined) {
  try {
    return await startPreviewAccounts(preview, env, mailer);
  } catch (error) {
    log.error(
      "The preview is closed, because its accounts could not be loaded. If they are damaged, delete the files {path}* and restart the container: new test accounts are then created. {error}",
      { path: preview.databasePath, error },
    );
    return { host: preview.host, accounts: null, sqlite: undefined, socket: undefined };
  }
}

async function start(env: Env): Promise<void> {
  const { sqlite, db } = openAuthDatabase(env.databasePath, "AUTH_DATABASE_URL");
  log.info("Database migrations are up to date");

  const bootstrap = await bootstrapAdmin({ db, hashPassword, newId, admin: env.admin });
  if (bootstrap.kind === "create") {
    log.info("Created the first admin {email}", { email: env.admin.email });
  }
  if (bootstrap.kind === "promote") {
    log.warning(
      "No admin who can sign in was left: restored admin access for {email} from the environment",
      {
        email: env.admin.email,
      },
    );
  }

  const mailer = env.mail === undefined ? undefined : createMailer(env.mail);
  if (mailer === undefined) {
    log.info("SMTP_URL is not set: email verification and password recovery are off");
  }

  const website = createAccounts({
    db,
    scope: "website",
    hosts: env.hosts,
    secret: env.secret,
    defaults: { signupEnabled: true },
    env,
    mailer,
  });
  const preview =
    env.preview === undefined ? undefined : await tryPreviewAccounts(env.preview, env, mailer);

  const app = createApp({
    hosts: env.hosts,
    agentHost: env.agentHost,
    siteName: env.siteName,
    website,
    preview,
    secret: env.secret,
    pingDatabase: async () => {
      await db.run(sql`select 1`);
    },
    recoveryEnabled: mailer !== undefined,
    findSessionUser: (sessionId) => findSessionUser(db, sessionId),
  });

  // Throws when the address cannot be bound, which ends the start like any other failure.
  const server = Bun.serve(
    serveOptions(app.fetch, (error) => {
      log.error("Unhandled error in the HTTP server: {error}", { error });
    }),
  );
  log.info("Auth server listening on http://{host}:{port} for {hosts}", {
    host: server.hostname,
    port: server.port,
    hosts: [...env.hosts, ...(preview === undefined ? [] : [preview.host])].join(", "),
  });

  let stopping = false;
  const stop = async (signal: string) => {
    if (stopping) {
      return;
    }
    stopping = true;
    log.info("Received {signal}, shutting down", { signal });

    // Requests still open after the grace period are cut so that s6 is not kept waiting.
    const timer = setTimeout(() => {
      void server.stop(true);
    }, SHUTDOWN_GRACE_SECONDS * 1000);

    // Stops accepting, closes idle connections and waits for the requests in flight.
    await server.stop();
    clearTimeout(timer);
    void preview?.socket?.stop(true);
    preview?.sqlite?.close();
    sqlite.close();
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
  log.fatal("The auth server could not start: {error}", { error });
  process.exit(1);
}
