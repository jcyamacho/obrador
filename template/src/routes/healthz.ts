import { createFileRoute } from "@tanstack/react-router";
import { profiles } from "@/db/schema";
import { healthResponse } from "@/lib/health";

// The database module opens the file when it is first imported. Importing it inside the check
// turns a file that cannot be opened into a 503, like any other database failure.
//
// SQLite creates a missing file on open, so "the database answers" has to mean more than a
// connection: the query reads a table of the app, and fails on an empty or unmigrated file.
async function checkDatabase(): Promise<void> {
  const { db } = await import("@/db");
  await db.select({ id: profiles.id }).from(profiles).limit(1);
}

// Contract with the deployer and the proxy: 200 only when the server and the database answer,
// else 503. Keep the path, the method and the meaning of the two status codes.
export const Route = createFileRoute("/healthz")({
  server: {
    handlers: {
      GET: () => healthResponse(checkDatabase),
    },
  },
});
