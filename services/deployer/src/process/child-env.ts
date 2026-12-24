import { type AppEnvSource, SYSTEM_NAMES, type Variables } from "@/app-env.ts";
import type { UnixUser } from "./runner.ts";

export type BaseEnvInput = { path: string; agentHome: string; obradorHome: string };

// The only variables a child receives besides the app variables. The deployer's own environment
// holds secrets such as GIT_REMOTE_TOKEN and must never be passed on.
export function baseEnvironment(user: UnixUser, input: BaseEnvInput): Variables {
  const homes: Record<UnixUser, string> = {
    agent: input.agentHome,
    app: "/nonexistent",
    obrador: input.obradorHome,
  };
  return {
    PATH: input.path,
    HOME: homes[user],
    USER: user,
    LOGNAME: user,
    LANG: "C.UTF-8",
  };
}

const LOOPBACK = "127.0.0.1";

export function releaseEnvironment(base: Variables, prod: Variables, port: number): Variables {
  return {
    ...prod,
    PORT: String(port),
    HOST: LOOPBACK,
    NITRO_HOST: LOOPBACK,
    ...base,
  };
}

export function devEnvironment(base: Variables, dev: Variables, extra: Variables = {}): Variables {
  return { ...dev, ...extra, CI: "true", ...base };
}

export interface ChildEnv {
  // git, tar, rm and other tools that need no app variables.
  plain(user: UnixUser, extra?: Variables): Variables;
  dev(extra?: Variables): Promise<Variables>;
  release(port: number): Promise<Variables>;
  // Production values, for redacting output that the agent can read.
  prodValues(): Promise<string[]>;
}

export function createChildEnv(input: BaseEnvInput, appEnv: AppEnvSource): ChildEnv {
  return {
    plain: (user, extra = {}) => ({ ...extra, ...baseEnvironment(user, input) }),
    async dev(extra = {}) {
      const dev = await appEnv.load("dev");
      return devEnvironment(baseEnvironment("agent", input), dev, extra);
    },
    async release(port) {
      const prod = await appEnv.load("prod");
      return releaseEnvironment(baseEnvironment("app", input), prod, port);
    },
    async prodValues() {
      const prod = await appEnv.load("prod");
      // System variables are paths, host names and the name of the website, not secrets; redacting
      // them would only make logs harder to read.
      const userDefined = Object.entries(prod).filter(([name]) => !SYSTEM_NAMES.includes(name));
      return userDefined.map(([, value]) => value);
    },
  };
}
