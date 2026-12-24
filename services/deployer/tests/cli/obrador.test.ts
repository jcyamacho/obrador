import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "bun:test";
import { emptyStatus, TEST_ACCOUNTS } from "../helpers.ts";

const cli = join(import.meta.dir, "../../cli/obrador.ts");

type CliRun = { stdout: string; stderr: string; exitCode: number; requests: string[] };

async function runCli(args: string[], answer: () => Response): Promise<CliRun> {
  const runDir = mkdtempSync(join(tmpdir(), "obrador-cli-"));
  const requests: string[] = [];
  const server = Bun.serve({
    unix: join(runDir, "deployer.sock"),
    fetch: (request) => {
      requests.push(`${request.method} ${new URL(request.url).pathname}`);
      return answer();
    },
  });

  try {
    const child = Bun.spawn([process.execPath, cli, ...args], {
      env: { PATH: process.env.PATH, OBRADOR_RUN_DIR: runDir },
      stdout: "pipe",
      stderr: "pipe",
    });
    const [stdout, stderr, exitCode] = await Promise.all([
      new Response(child.stdout).text(),
      new Response(child.stderr).text(),
      child.exited,
    ]);
    return { stdout, stderr, exitCode, requests };
  } finally {
    await server.stop(true);
    rmSync(runDir, { recursive: true, force: true });
  }
}

test("the agent reads the test accounts, and only the reset changes them", async () => {
  const answer = () => Response.json({ ok: true, accounts: TEST_ACCOUNTS });

  const read = await runCli(["preview", "accounts"], answer);
  assert.deepEqual(read.requests, ["GET /v1/preview/accounts"]);
  for (const { email, password, id } of TEST_ACCOUNTS) {
    for (const value of [email, password, id]) assert.ok(read.stdout.includes(value), value);
  }

  const reset = await runCli(["preview", "reset-accounts"], answer);
  assert.deepEqual(reset.requests, ["POST /v1/preview/accounts/reset"]);
});

test("an unknown action of the preview reaches nothing and names the ones that exist", async () => {
  const run = await runCli(["preview", "reset"], () => Response.json({ ok: true }));
  assert.equal(run.exitCode, 1);
  assert.deepEqual(run.requests, []);
  assert.match(run.stderr, /restart, accounts or reset-accounts/);
});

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

test("the status says that the website is offline, and nothing about one that is online", async () => {
  const offline = await runCli(["status"], () =>
    Response.json({ ...emptyStatus(), website: "offline" }),
  );
  const online = await runCli(["status"], () => Response.json(emptyStatus()));

  assert.match(offline.stdout, /^Website: +offline/m);
  assert.doesNotMatch(online.stdout, /Website:/);
});
