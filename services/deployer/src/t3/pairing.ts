import { join } from "node:path";
import type { ChildEnv } from "@/process/child-env.ts";
import { errorMessage } from "@/logging.ts";
import type { ProcessRunner } from "@/process/runner.ts";

// Everything that knows about T3 Code lives in this folder.

export const T3CODE_PORT = 4300;
const PAIR_MARKER = "/pair#token=";
const PAIRING_TIMEOUT_MS = 60_000;

export type PairingResult = { kind: "link"; url: string } | { kind: "raw"; output: string };

export function pairingBaseUrl(agentHost: string, scheme: "http" | "https"): string {
  return `${scheme}://${agentHost}`;
}

function stringValues(value: unknown): string[] {
  if (typeof value === "string") return [value];
  if (Array.isArray(value)) return value.flatMap(stringValues);
  if (value !== null && typeof value === "object")
    return Object.values(value).flatMap(stringValues);
  return [];
}

function tokenField(value: unknown): string | undefined {
  if (value === null || typeof value !== "object") return undefined;
  if (Array.isArray(value)) return value.map(tokenField).find((token) => token !== undefined);

  const record = value as Record<string, unknown>;
  if (typeof record.token === "string" && record.token !== "") return record.token;
  return Object.values(record)
    .map(tokenField)
    .find((token) => token !== undefined);
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

// The command runs as the agent, so its output is untrusted: a link is offered only when it stays
// on the agent host.
function sameOrigin(url: string, baseUrl: string): boolean {
  return URL.canParse(url) && new URL(url).origin === new URL(baseUrl).origin;
}

// The JSON shape of `t3 auth pairing create --json` is not documented. Accept, in order: any
// string that holds a pairing link, a `token` field, a link in plain text. Otherwise return the
// raw output for the admin to read.
export function parsePairingOutput(output: string, baseUrl: string): PairingResult {
  const trimmed = output.trim();
  const json = parseJson(trimmed);

  const fromJson = stringValues(json).find((value) => value.includes(PAIR_MARKER));
  const token = tokenField(json);
  const fromToken =
    token === undefined ? undefined : `${baseUrl}${PAIR_MARKER}${encodeURIComponent(token)}`;
  const fromText = /https?:\/\/[^\s"']*\/pair#token=[^\s"']+/.exec(trimmed)?.[0];

  const candidate = fromJson ?? fromToken ?? fromText;
  if (candidate !== undefined && sameOrigin(candidate, baseUrl))
    return { kind: "link", url: candidate };
  return { kind: "raw", output: trimmed };
}

export type PairingOptions = {
  runner: ProcessRunner;
  childEnv: ChildEnv;
  t3Bin: string;
  agentHome: string;
};

async function askForLink(options: PairingOptions, baseUrl: string): Promise<PairingResult> {
  const env = options.childEnv.plain("agent", { T3CODE_HOME: join(options.agentHome, ".t3") });
  const result = await options.runner.run({
    user: "agent",
    command: options.t3Bin,
    args: [
      "auth",
      "pairing",
      "create",
      "--base-url",
      baseUrl,
      "--label",
      "Obrador panel",
      "--json",
    ],
    cwd: options.agentHome,
    env,
    timeoutMs: PAIRING_TIMEOUT_MS,
  });

  if (result.code !== 0) {
    const detail = result.output.trim() || `exit code ${result.code}`;
    return { kind: "raw", output: `t3 auth pairing create failed: ${detail}` };
  }
  // T3 Code can print an error and still exit with 0. Then stdout is empty and the admin needs
  // to see what it wrote on stderr.
  const text = result.stdout.trim() === "" ? result.output : result.stdout;
  return parsePairingOutput(text, baseUrl);
}

// The command answers from the agent's own process, which can be too busy to answer in time.
export async function createPairingLink(
  options: PairingOptions,
  baseUrl: string,
): Promise<PairingResult> {
  try {
    return await askForLink(options, baseUrl);
  } catch (error) {
    return { kind: "raw", output: errorMessage(error) };
  }
}
