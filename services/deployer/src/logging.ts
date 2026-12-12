import { configure, getConsoleSink, getLogger, type Logger } from "@logtape/logtape";

export async function setupLogging(): Promise<void> {
  await configure({
    sinks: { console: getConsoleSink() },
    loggers: [
      { category: ["obrador"], lowestLevel: "info", sinks: ["console"] },
      { category: ["logtape", "meta"], lowestLevel: "warning", sinks: ["console"] },
    ],
  });
}

export function moduleLogger(name: string): Logger {
  return getLogger(["obrador", "deployer", name]);
}

export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
