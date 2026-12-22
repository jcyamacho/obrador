import { spawnSync } from "node:child_process";
import { describe, expect, it } from "bun:test";

// The deployer runs this import with the production variables before it builds. Bun reads a
// local .env by itself, and `--no-env-file` keeps it from filling in what a test leaves out.
const importEnv = ["--no-env-file", "-e", "await import('./src/env.ts')"];

const complete = {
  NODE_ENV: "production",
  DATABASE_URL: "file:/data/db/prod/app.db",
  AUTH_INTERNAL_URL: "http://127.0.0.1:4100",
  APP_HOST: "app.example.com",
  AGENT_HOST: "agent.example.com",
};

function runWith(variables: Record<string, string>) {
  const env = { PATH: process.env.PATH, ...variables };
  return spawnSync(process.execPath, importEnv, { env, encoding: "utf8" });
}

describe("src/env.ts loaded on its own", () => {
  it("succeeds when every variable is set", () => {
    const result = runWith(complete);

    expect(result.stderr).toBe("");
    expect(result.status).toBe(0);
  });

  it("fails and names the variable that is missing", () => {
    const { DATABASE_URL: _removed, ...incomplete } = complete;

    const result = runWith(incomplete);

    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain("DATABASE_URL");
    expect(result.stderr).not.toContain("AUTH_INTERNAL_URL");
  });

  it("fails when DATABASE_URL is not a file: URL", () => {
    const result = runWith({ ...complete, DATABASE_URL: "postgres://app@127.0.0.1:5432/app" });

    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain("DATABASE_URL: must be a file: URL");
  });
});
