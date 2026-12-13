import { randomBytes } from "node:crypto";
import { generateId } from "better-auth";
import { hashPassword } from "better-auth/crypto";
import { eq, sql } from "drizzle-orm";
import { createAuthGateway } from "./auth.ts";
import { bootstrapAdmin } from "./bootstrap.ts";
import { openDatabase } from "./db/client.ts";
import { runMigrations } from "./db/migrate.ts";
import { user } from "./db/schema.ts";
import { type Env, EnvError, parseEnv } from "./env.ts";
import { configureLogging, moduleLogger } from "./logging.ts";
import { createMailer } from "./mail.ts";
import type { Provider } from "./pages/providers.ts";
import { createRouter } from "./router.ts";
import { serveOptions } from "./server.ts";
import { createSettingsStore } from "./settings.ts";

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

function openAuthDatabase(path: string) {
  try {
    return openDatabase(path);
  } catch (error) {
    throw new Error("Could not open the database file named by AUTH_DATABASE_URL", {
      cause: error,
    });
  }
}

async function start(env: Env): Promise<void> {
  const { sqlite, db } = openAuthDatabase(env.databasePath);

  runMigrations(sqlite, db);
  log.info("Database migrations are up to date");

  const bootstrap = await bootstrapAdmin({
    db,
    admin: env.admin,
    hashPassword,
    newId: () => generateId(),
  });
  if (bootstrap.kind === "create") {
    log.info("Created the first admin {email}", { email: env.admin.email });
  }
  if (bootstrap.kind === "promote") {
    log.warning("No admin was left: restored admin access for {email} from the environment", {
      email: env.admin.email,
    });
  }

  const settings = createSettingsStore(db);
  const mailer = env.mail === undefined ? undefined : createMailer(env.mail);
  if (mailer === undefined) {
    log.info("SMTP_URL is not set: email verification and password recovery are off");
  }

  const auth = createAuthGateway({
    env,
    db,
    mailer,
    isSignupEnabled: async () => {
      const current = await settings.get();
      return current.signupEnabled;
    },
    clearMustChangePassword: async (userId) => {
      await db.update(user).set({ mustChangePassword: false }).where(eq(user.id, userId));
    },
  });

  const githubProviders: Provider[] = env.github === undefined ? [] : ["github"];
  const googleProviders: Provider[] = env.google === undefined ? [] : ["google"];

  const handle = createRouter({
    hosts: env.hosts,
    agentHost: env.agentHost,
    auth,
    settings,
    pingDatabase: async () => {
      await db.run(sql`select 1`);
    },
    recoveryEnabled: mailer !== undefined,
    providers: [...githubProviders, ...googleProviders],
    newNonce: () => randomBytes(16).toString("base64"),
  });

  // Throws when the address cannot be bound, which ends the start like any other failure.
  const server = Bun.serve(
    serveOptions(env.port, handle, (error) => {
      log.error("Unhandled error in the HTTP server: {error}", { error });
    }),
  );
  log.info("Auth server listening on http://{host}:{port} for {hosts}", {
    host: server.hostname,
    port: server.port,
    hosts: env.hosts.join(", "),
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
