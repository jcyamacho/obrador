import { appendFileSync, mkdirSync, renameSync, statSync } from "node:fs";
import { open } from "node:fs/promises";
import { dirname } from "node:path";
import { errorMessage, moduleLogger } from "./logging.ts";

const log = moduleLogger("logs");

export type LogSink = { write(text: string): void };

const DEFAULT_MAX_BYTES = 5 * 1024 * 1024;
const TAIL_READ_BYTES = 512 * 1024;

// One previous generation is kept as `<file>.1`. Writing never throws: the output of a child
// process arrives in an event handler, where an error such as a full disk would end the deployer,
// and the website with it.
export function createRotatingLog(file: string, maxBytes = DEFAULT_MAX_BYTES): LogSink {
  let size: number | null = null;
  let failing = false;

  function append(text: string): void {
    if (size === null) {
      mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
      size = statSync(file, { throwIfNoEntry: false })?.size ?? 0;
    }

    const bytes = Buffer.byteLength(text);
    if (size > 0 && size + bytes > maxBytes) {
      renameSync(file, `${file}.1`);
      size = 0;
    }
    appendFileSync(file, text, { mode: 0o600 });
    size += bytes;
  }

  return {
    write(text) {
      try {
        append(text);
        failing = false;
      } catch (error) {
        // Once per outage: a busy process would otherwise flood the container log.
        if (!failing) {
          log.error("Cannot write {file}, so its output is lost: {message}", {
            file,
            message: errorMessage(error),
          });
        }
        failing = true;
      }
    },
  };
}

export function tailLines(text: string, count: number): string[] {
  const lines = text.split("\n");
  if (lines.at(-1) === "") lines.pop();
  return count >= lines.length ? lines : lines.slice(lines.length - count);
}

export async function readTail(file: string, count: number): Promise<string[]> {
  let handle: Awaited<ReturnType<typeof open>>;
  try {
    handle = await open(file, "r");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw error;
  }

  try {
    const info = await handle.stat();
    const length = Math.min(info.size, TAIL_READ_BYTES);
    const buffer = Buffer.alloc(length);
    await handle.read(buffer, 0, length, info.size - length);
    const text = buffer.toString("utf8");
    const startsMidLine = length < info.size;
    const complete = startsMidLine ? text.slice(text.indexOf("\n") + 1) : text;
    return tailLines(complete, count);
  } finally {
    await handle.close();
  }
}

export type LineSplitter = { push(chunk: string): void; flush(): void };

export function createLineSplitter(onLine: (line: string) => void): LineSplitter {
  let rest = "";

  return {
    push(chunk) {
      const parts = (rest + chunk).split("\n");
      rest = parts.pop() ?? "";
      for (const part of parts) onLine(part.replace(/\r$/, ""));
    },
    flush() {
      if (rest !== "") onLine(rest);
      rest = "";
    },
  };
}

const MIN_SECRET_LENGTH = 6;

// The output is redacted line by line, so a secret of several lines, such as a private key, never
// matches as a whole.
function secretParts(secret: string): string[] {
  return [secret, ...secret.split("\n").map((line) => line.trim())];
}

// Exact-match redaction. It stops accidental leaks (an error that echoes a value); code that
// encodes a value before printing it is not stopped.
export function redact(text: string, secrets: readonly string[]): string {
  const ordered = secrets
    .flatMap(secretParts)
    .filter((part) => part.length >= MIN_SECRET_LENGTH)
    .sort((a, b) => b.length - a.length);

  let result = text;
  for (const secret of ordered) result = result.replaceAll(secret, "[redacted]");
  return result;
}
