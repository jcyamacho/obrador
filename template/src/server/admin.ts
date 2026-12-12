import { createServerFn } from "@tanstack/react-start";
import { env } from "@/env";
import { requireRole } from "@/lib/auth";

/** Protocol-relative, so the link keeps the scheme of the page that shows it. */
export const getAgentUrl = createServerFn({ method: "GET" }).handler(async () => {
  await requireRole("admin");

  return `//${env.AGENT_HOST}/`;
});
