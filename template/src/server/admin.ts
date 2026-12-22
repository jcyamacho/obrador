import { createServerFn } from "@tanstack/react-start";
import { env } from "@/env";
import { requireRole } from "@/server/auth";

/**
 * The address of the Obrador panel, the one way from the app to the rest of the installation. The
 * app cannot tell whether this browser is paired with the agent, and the panel leads to pairing
 * when it is not. The address is protocol-relative, so it keeps the scheme of the page that shows
 * it.
 */
export const getPanelUrl = createServerFn({ method: "GET" }).handler(async () => {
  await requireRole("admin");

  return `//${env.AGENT_HOST}/_obrador/`;
});
