import { Database } from "bun:sqlite";
import { existsSync } from "node:fs";

export type MediaUsage = { images: number; bytes: number };

// The media service owns this database. Its contract names the columns; the deployer reads only
// the images that are not deleted.
const USAGE_QUERY = "SELECT count(*), coalesce(sum(bytes), 0) FROM images WHERE deleted IS NULL";

// Usage of the production media store. A store that does not exist yet holds nothing. Null
// means the database could not be read; the caller then shows no figure.
export function readMediaUsage(database: string): MediaUsage | null {
  if (!existsSync(database)) return { images: 0, bytes: 0 };

  let connection: Database | undefined;
  try {
    connection = new Database(database, { readonly: true });
    const row = connection.query(USAGE_QUERY).values()[0];
    return { images: Number(row?.[0] ?? 0), bytes: Number(row?.[1] ?? 0) };
  } catch {
    return null;
  } finally {
    connection?.close();
  }
}
