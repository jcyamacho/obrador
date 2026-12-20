import type { ProcessRunner } from "./runner.ts";

// Resident memory of each part of the installation, in bytes. Resident memory counts a page
// that several processes share once for each of them, so the figures run a little high.
export type PartsMemory = {
  website: number;
  agent: number;
  preview: number;
  // The proxy, the auth server, the media service, the deployer and the process supervisor.
  services: number;
};

const KIBIBYTE = 1024;

/**
 * Adds up the lines of `ps -eo user,pgid,rss`. The agent and the preview's dev server run as the
 * same Unix user, so the dev server is told apart by its process group, which the deployer knows
 * because it started it.
 */
export function sumMemory(psOutput: string, previewGroup: number | null): PartsMemory {
  const total: PartsMemory = { website: 0, agent: 0, preview: 0, services: 0 };

  for (const line of psOutput.split("\n")) {
    const [user, group, resident] = line.trim().split(/\s+/);
    const bytes = Number(resident) * KIBIBYTE;
    if (user === undefined || !Number.isFinite(bytes)) continue;

    const inPreview = previewGroup !== null && Number(group) === previewGroup;
    if (user === "app") total.website += bytes;
    else if (user !== "agent") total.services += bytes;
    else if (inPreview) total.preview += bytes;
    else total.agent += bytes;
  }

  return total;
}

/** The memory of each part, or null when `ps` cannot report it. */
export async function readPartsMemory(
  runner: ProcessRunner,
  path: string,
  previewGroup: number | null,
): Promise<PartsMemory | null> {
  const result = await runner.run({
    user: "obrador",
    command: "ps",
    // The width keeps a long user name whole; without a header every line is a process.
    args: ["-eo", "user:32,pgid,rss", "--no-headers"],
    cwd: "/",
    env: { PATH: path },
  });
  return result.code === 0 ? sumMemory(result.stdout, previewGroup) : null;
}
