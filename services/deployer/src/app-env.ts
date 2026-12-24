import { readFile } from "node:fs/promises";
import { z } from "zod";
import { type FileAccess, readFileIfExists, writeFileAtomic } from "./files.ts";

export type EnvKind = "prod" | "dev";
export type Variables = Record<string, string>;
export type AppEnv = Record<EnvKind, Variables>;

export const AUTH_INTERNAL_URL = "http://127.0.0.1:4100";

// HOST and NITRO_HOST are not in the contract's list: the deployer sets them on releases so that a
// release listens on loopback only.
export const RESERVED_NAMES: readonly string[] = [
  "DATABASE_URL",
  "NODE_ENV",
  "PORT",
  "AUTH_INTERNAL_URL",
  "APP_HOST",
  "AGENT_HOST",
  "PREVIEW_HOST",
  "HOST",
  "NITRO_HOST",
];

// SITE_NAME is not reserved: an app variable with that name replaces the value of the installation.
export const SYSTEM_NAMES: readonly string[] = [...RESERVED_NAMES, "SITE_NAME"];

const VARIABLE_NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;
const UNQUOTED_VALUE = /^[A-Za-z0-9_@%+=:,./-]+$/;

export function validateVariable(name: string, value: string): string | null {
  if (!VARIABLE_NAME.test(name)) {
    return "A variable name uses letters, digits and underscores, and does not start with a digit.";
  }
  if (RESERVED_NAMES.includes(name)) {
    return `${name} is set by Obrador and cannot be changed here.`;
  }
  if (value.includes("\0")) return "A value cannot contain a NUL character.";
  return null;
}

export type SystemInput = {
  databaseUrl: string;
  appHost: string;
  agentHost: string;
  // Present only when the installation has a preview host.
  previewHost?: string | undefined;
  // Present only when the installation has a name.
  siteName?: string | undefined;
};

export function systemVariables(kind: EnvKind, input: SystemInput): Variables {
  return {
    DATABASE_URL: input.databaseUrl,
    NODE_ENV: kind === "prod" ? "production" : "development",
    AUTH_INTERNAL_URL,
    APP_HOST: input.appHost,
    AGENT_HOST: input.agentHost,
    ...(input.previewHost === undefined ? {} : { PREVIEW_HOST: input.previewHost }),
    ...(input.siteName === undefined ? {} : { SITE_NAME: input.siteName }),
  };
}

export function mergeVariables(system: Variables, user: Variables): Variables {
  const allowed = Object.entries(user).filter(([name]) => !RESERVED_NAMES.includes(name));
  const sorted = allowed.sort(([a], [b]) => a.localeCompare(b));
  return { ...system, ...Object.fromEntries(sorted) };
}

function shellQuote(value: string): string {
  if (UNQUOTED_VALUE.test(value)) return value;
  const escaped = value.replaceAll("'", "'\\''");
  return `'${escaped}'`;
}

// Output that a POSIX shell can source: every value is one shell word.
export function renderEnvFile(variables: Variables): string {
  const lines = Object.entries(variables).map(([name, value]) => `${name}=${shellQuote(value)}`);
  return `${lines.join("\n")}\n`;
}

// Reads what renderEnvFile writes: unquoted text, single-quoted spans (which may contain line
// breaks) and backslash escapes outside quotes.
export function parseEnvFile(text: string): Variables {
  const variables: Variables = {};
  let index = 0;

  while (index < text.length) {
    const lineEnd = text.indexOf("\n", index);
    const lineStop = lineEnd === -1 ? text.length : lineEnd;
    const equals = text.indexOf("=", index);
    const name = equals === -1 || equals > lineStop ? "" : text.slice(index, equals).trim();

    if (!VARIABLE_NAME.test(name)) {
      index = lineStop + 1;
      continue;
    }

    const word = readShellWord(text, equals + 1);
    variables[name] = word.value;
    index = word.end + 1;
  }

  return variables;
}

function readShellWord(text: string, start: number): { value: string; end: number } {
  let value = "";
  let index = start;

  while (index < text.length) {
    const char = text[index];
    if (char === "\n") break;

    if (char === "'") {
      const close = text.indexOf("'", index + 1);
      const stop = close === -1 ? text.length : close;
      value += text.slice(index + 1, stop);
      index = stop + 1;
    } else if (char === "\\") {
      value += text[index + 1] ?? "";
      index += 2;
    } else {
      value += char;
      index += 1;
    }
  }

  return { value, end: index };
}

export function withVariable(env: AppEnv, kind: EnvKind, name: string, value: string): AppEnv {
  return { ...env, [kind]: { ...env[kind], [name]: value } };
}

export function withoutVariable(env: AppEnv, kind: EnvKind, name: string): AppEnv {
  const remaining = Object.entries(env[kind]).filter(([key]) => key !== name);
  return { ...env, [kind]: Object.fromEntries(remaining) };
}

const appEnvSchema = z.object({
  prod: z.record(z.string(), z.string()).default({}),
  dev: z.record(z.string(), z.string()).default({}),
});

export async function readAppEnv(file: string): Promise<AppEnv> {
  const text = await readFileIfExists(file);
  if (text === null) return { prod: {}, dev: {} };
  return appEnvSchema.parse(JSON.parse(text));
}

export async function writeAppEnv(file: string, env: AppEnv): Promise<void> {
  const text = `${JSON.stringify(env, null, 2)}\n`;
  await writeFileAtomic(file, text, { mode: 0o600 });
}

export type RenderTarget = { file: string; access: FileAccess };

export async function writeEnvFile(target: RenderTarget, variables: Variables): Promise<void> {
  const text = renderEnvFile(variables);
  await writeFileAtomic(target.file, text, target.access);
}

export type AppEnvSource = { load(kind: EnvKind): Promise<Variables> };

export function createFileAppEnvSource(files: Record<EnvKind, string>): AppEnvSource {
  return {
    async load(kind) {
      const text = await readFile(files[kind], "utf8");
      return parseEnvFile(text);
    },
  };
}
