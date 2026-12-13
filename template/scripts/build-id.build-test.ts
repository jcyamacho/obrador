import { afterAll, expect, setDefaultTimeout, test } from "bun:test";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// Runs two real builds, so it is not part of `bun run check`. Run it with `bun run test:build`
// after a change to how the build id is produced or to the Vite configuration.
setDefaultTimeout(120_000);

const idPattern = /build-[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}/g;
const workDirectory = mkdtempSync(join(tmpdir(), "obrador-app-build-"));

afterAll(() => {
  rmSync(workDirectory, { recursive: true, force: true });
});

function build(name: string): string {
  const output = join(workDirectory, name);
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

test("a build has one id, shared by its browser and server code, and the next build has another", () => {
  const first = build("first");
  const second = build("second");

  const firstClient = idsIn(join(first, "public"));
  const firstServer = idsIn(join(first, "server"));
  const secondClient = idsIn(join(second, "public"));

  expect(firstClient).toHaveLength(1);
  expect(firstServer).toEqual(firstClient);
  expect(secondClient).toHaveLength(1);
  expect(secondClient).not.toEqual(firstClient);
});
