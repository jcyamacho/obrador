import { configure, getConsoleSink, getLogger, type Logger } from "@logtape/logtape";

export async function configureLogging(): Promise<void> {
  await configure({
    sinks: { console: getConsoleSink() },
    loggers: [
      { category: ["obrador"], sinks: ["console"], lowestLevel: "info" },
      { category: ["logtape", "meta"], sinks: ["console"], lowestLevel: "warning" },
    ],
  });
}

export function moduleLogger(module: string): Logger {
  return getLogger(["obrador", "media", module]);
}
