import { afterAll, expect, setDefaultTimeout, test } from "bun:test";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import viteConfig from "../vite.config.ts";

// Runs a real build into a temporary directory.
setDefaultTimeout(120_000);

const idPattern = /build-[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}/g;
const workDirectory = mkdtempSync(join(tmpdir(), "obrador-app-build-"));

afterAll(() => {
  rmSync(workDirectory, { recursive: true, force: true });
});

function build(): string {
  const output = join(workDirectory, "output");
  const env = { ...process.env, NODE_ENV: "production", BUILD_OUTPUT_DIR: output };
  const vite = Bun.spawnSync([process.execPath, "node_modules/vite/bin/vite.js", "build"], { env });

  if (vite.exitCode !== 0) {
    throw new Error(`vite build failed:\n${vite.stderr.toString()}`);
  }

  return output;
}

function idsIn(directory: string): string[] {
  const found = new Set<string>();

  for (const name of readdirSync(directory, { recursive: true }) as string[]) {
    if (/\.(m?js)$/.test(name)) {
      const source = readFileSync(join(directory, name), "utf8");
      for (const id of source.match(idPattern) ?? []) {
        found.add(id);
      }
    }
  }

  return [...found];
}

// The id is chosen when the configuration is loaded. This process loads it apart from the build,
// as another build would.
function idOfAnotherBuild(): string {
  const { define } = viteConfig({ command: "build", mode: "production" });
  return JSON.parse(define?.__BUILD_ID__);
}

test("a build has one id, shared by its browser and server code, and another build has another", () => {
  const output = build();
  const client = idsIn(join(output, "public"));
  const server = idsIn(join(output, "server"));
  const other = idOfAnotherBuild();

  expect(client).toHaveLength(1);
  expect(server).toEqual(client);
  expect(other).toMatch(idPattern);
  expect(client).not.toContain(other);
});
