import { existsSync } from "node:fs";
import { rm } from "node:fs/promises";
import { writeFileAtomic } from "./files.ts";

export type WebsiteState = "online" | "offline";

// Whether visitors reach the website. The active release runs in both states.
export interface Website {
  state(): WebsiteState;
  takeOffline(): Promise<void>;
  putOnline(): Promise<void>;
}

// The file is the stored state, so the website stays offline after a deploy and after a restart
// of the deployer or the container.
export function createWebsite(offlineFile: string): Website {
  return {
    state: () => (existsSync(offlineFile) ? "offline" : "online"),
    takeOffline: () => writeFileAtomic(offlineFile, "", { mode: 0o600 }),
    putOnline: () => rm(offlineFile, { force: true }),
  };
}
