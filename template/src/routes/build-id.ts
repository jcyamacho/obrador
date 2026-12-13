import { createFileRoute } from "@tanstack/react-router";
import { buildId } from "@/lib/build-version";

// An open tab asks this to learn whether a newer build was deployed. The answer is the id and
// nothing else, and it must never come from a cache.
export const Route = createFileRoute("/build-id")({
  server: {
    handlers: {
      GET: () => Response.json({ id: buildId }, { headers: { "cache-control": "no-store" } }),
    },
  },
});
