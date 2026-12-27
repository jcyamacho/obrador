import { randomBytes } from "node:crypto";
import { join } from "node:path";
import { Readable } from "node:stream";
import { openUntrustedFile } from "@/files.ts";
import { moduleLogger } from "@/logging.ts";
import { shortId } from "@/short-id.ts";
import type { PipelineDeps } from "./context.ts";
import { resolveMain } from "./snapshot.ts";

const log = moduleLogger("source-archive");
const MAX_ARCHIVE_BYTES = 1024 * 1024 * 1024;
// A site name has no limit, and a file name has one of 255 bytes.
const MAX_PROJECT_NAME = 60;

export type SourceArchive = { fileName: string; content: ReadableStream };

function slug(text: string): string {
  const withoutAccents = text.normalize("NFKD").replace(/\p{Mark}/gu, "");
  const words = withoutAccents.toLowerCase().match(/[a-z0-9]+/g) ?? [];
  return words.join("-").slice(0, MAX_PROJECT_NAME).replace(/-$/, "");
}

// The result is safe in a file name, in a header and as an argument. A name without Latin letters
// or digits leaves nothing, and the host of the website takes its place.
export function projectName(siteName: string | undefined, appHost: string): string {
  return slug(siteName ?? "") || slug(appHost);
}

export function archiveName(project: string, now: Date, sha: string): string {
  const date = now.toISOString().slice(0, 10);
  return `${project}-${date}-${shortId(sha)}`;
}

/**
 * Packs the files of the last commit of `main` in a zip. The repository belongs to the agent, so
 * git runs as `agent`, and the zip is an untrusted file. It is deleted before its content is read,
 * so a download that stops halfway leaves nothing on the disk.
 */
export async function createSourceArchive(
  deps: PipelineDeps,
  project: string,
): Promise<SourceArchive> {
  const { paths, runner } = deps;
  const sha = await resolveMain(deps);
  const name = archiveName(project, deps.clock.now(), sha);
  // Two downloads can run at the same time.
  const file = join(paths.builds, `${sha}.${randomBytes(6).toString("hex")}.zip`);
  const agent = (command: string, args: string[]) =>
    runner.run({
      user: "agent",
      command,
      args,
      cwd: paths.workspace,
      env: deps.childEnv.plain("agent"),
    });

  try {
    const options = ["--format=zip", `--prefix=${name}/`, `--output=${file}`];
    const packed = await agent("git", ["archive", ...options, sha]);
    if (packed.code !== 0) {
      const outcome = packed.signal ?? `code ${packed.code}`;
      throw new Error(`git archive exited with ${outcome}. ${packed.output.trim()}`.trim());
    }

    const handle = await openUntrustedFile(file, MAX_ARCHIVE_BYTES);
    const stream = handle.createReadStream({ end: MAX_ARCHIVE_BYTES });
    // The same class at run time: only the types of Node.js and of the web differ.
    const content = Readable.toWeb(stream) as unknown as ReadableStream;
    return { fileName: `${name}.zip`, content };
  } finally {
    const removed = await agent("rm", ["-f", "--", file]);
    if (removed.code !== 0) log.warn("Could not delete {file}", { file });
  }
}
