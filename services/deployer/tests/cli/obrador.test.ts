import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "bun:test";

const cli = join(import.meta.dir, "../../cli/obrador.ts");

test("a reader that closes the output early does not make a command fail", async () => {
  const runDir = mkdtempSync(join(tmpdir(), "obrador-cli-"));
  const lines = Array.from({ length: 20_000 }, (_, index) => `line ${index} of the log`);
  const server = Bun.serve({
    unix: join(runDir, "deployer.sock"),
    fetch: () => Response.json({ lines }),
  });

  try {
    // The subshell prints the exit code of the CLI, which the pipeline itself does not report.
    const script = '{ "$BUN" "$CLI" logs; echo "exit $?" >&2; } | head -n 1';
    const child = Bun.spawn(["/bin/sh", "-c", script], {
      env: { PATH: process.env.PATH, BUN: process.execPath, CLI: cli, OBRADOR_RUN_DIR: runDir },
      stdout: "pipe",
      stderr: "pipe",
    });
    const [stdout, stderr] = await Promise.all([
      new Response(child.stdout).text(),
      new Response(child.stderr).text(),
    ]);

    assert.equal(stdout, "line 0 of the log\n");
    assert.equal(stderr, "exit 0\n");
  } finally {
    await server.stop(true);
    rmSync(runDir, { recursive: true, force: true });
  }
});
