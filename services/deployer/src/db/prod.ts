import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import type { ChildEnv } from "@/process/child-env.ts";
import type { ProcessRunner } from "@/process/runner.ts";
import { backupDatabase } from "./backup.ts";
import { pendingTags } from "./migrations.ts";
import { ensureDatabaseFile } from "./sqlite.ts";

// What the pipeline does with the production database.
export interface ProdDatabase {
  // Creates the database file with the group and mode that let user `app` write it.
  ensure(): Promise<void>;
  // Tags of the migrations in the release that are not applied yet.
  pending(drizzleDir: string): Promise<string[]>;
  // Applies the pending migrations and returns the output of the migrator. They run in one
  // transaction, so a migrator that is stopped leaves the database as it was.
  migrate(drizzleDir: string, signal?: AbortSignal): Promise<string>;
  backup(target: string): Promise<void>;
}

const MIGRATE_SCRIPT = fileURLToPath(new URL("../bin/migrate.ts", import.meta.url));

export type ProdDatabaseOptions = { database: string; runner: ProcessRunner; childEnv: ChildEnv };

export function createProdDatabase(options: ProdDatabaseOptions): ProdDatabase {
  const { database } = options;

  return {
    ensure: () => ensureDatabaseFile(database),
    pending: (drizzleDir) => pendingTags(database, drizzleDir),
    backup: (target) => backupDatabase(database, target),

    // Migration SQL is written by the agent. Inside the deployer it could ATTACH the auth
    // database or write files as `obrador`, so it runs in a process of user `app`, which can
    // reach exactly what the release itself can.
    async migrate(drizzleDir, signal) {
      const result = await options.runner.run({
        user: "app",
        // The Bun binary that runs the deployer, so the child does not depend on PATH.
        command: process.execPath,
        args: [MIGRATE_SCRIPT, database, drizzleDir],
        cwd: dirname(database),
        env: options.childEnv.plain("app"),
        signal,
      });
      if (result.code !== 0) {
        const detail = result.output.trim().slice(-2000);
        throw new Error(detail === "" ? `The migrator exited with code ${result.code}.` : detail);
      }
      return result.output.trim();
    },
  };
}
