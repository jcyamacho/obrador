import { createServerFn } from "@tanstack/react-start";
import { env } from "@/env";
import { requireRole } from "@/lib/auth";

/**
 * Links to the other parts of the installation. They are protocol-relative, so each keeps the
 * scheme of the page that shows it. `previewUrl` is null when the installation has no preview.
 */
export const getInstallationLinks = createServerFn({ method: "GET" }).handler(async () => {
  await requireRole("admin");

  return {
    agentUrl: `//${env.AGENT_HOST}/`,
    panelUrl: `//${env.AGENT_HOST}/_obrador/`,
    previewUrl: env.PREVIEW_HOST ? `//${env.PREVIEW_HOST}/` : null,
  };
});
