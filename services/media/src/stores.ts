import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { openDatabase } from "./db/client.ts";
import { runMigrations } from "./db/migrate.ts";
import type { StoreName } from "./hosts.ts";
import type { Store } from "./router.ts";
import { createImageIndex } from "./store.ts";

export const STORE_NAMES: readonly StoreName[] = ["prod", "dev"];

export type OpenStore = Store & { close: () => void };

/**
 * Opens `<mediaDir>/<name>/media.db`, migrated. The appliance creates the
 * store directories; they are created here too, private to this user, for a
 * development run.
 */
export async function openStore(mediaDir: string, name: StoreName): Promise<OpenStore> {
  const root = join(mediaDir, name);
  await mkdir(root, { recursive: true, mode: 0o700 });

  const { sqlite, db } = openDatabase(join(root, "media.db"));
  runMigrations(sqlite, db);
  return { root, index: createImageIndex(sqlite, db), close: () => sqlite.close() };
}
