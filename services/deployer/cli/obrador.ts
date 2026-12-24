#!/usr/bin/env bun
import { userInfo } from "node:os";
import { join } from "node:path";
import { cac } from "cac";

// The agent's only door to the infrastructure: HTTP over the deployer's Unix socket.

const runDir = process.env.OBRADOR_RUN_DIR ?? "/run/obrador";
const socketPath = join(runDir, "deployer.sock");

class CliError extends Error {}

function caller(): string {
  try {
    return userInfo().username;
  } catch {
    return "unknown";
  }
}

function connectionError(error: NodeJS.ErrnoException): CliError {
  if (error.code === "ENOENT" || error.code === "ECONNREFUSED") {
    return new CliError(
      `The deployer is not answering on ${socketPath}. It may still be starting: wait a few seconds and try again. If it keeps failing, ask an admin to check the appliance logs.`,
    );
  }
  if (error.code === "EACCES") {
    return new CliError(
      `User '${caller()}' may not use ${socketPath}. Run obrador as user 'agent'.`,
    );
  }
  return new CliError(`Could not reach the deployer on ${socketPath}: ${error.message}`);
}

async function send(method: "GET" | "POST", path: string, body?: unknown): Promise<Response> {
  const headers: Record<string, string> = { "x-obrador-caller": caller() };
  if (body !== undefined) headers["content-type"] = "application/json";

  try {
    // The request goes to the socket, so the host name is never resolved. A deploy can stay
    // silent for longer than the idle limit that fetch applies by default.
    return await fetch(`http://localhost${path}`, {
      unix: socketPath,
      method,
      headers,
      body: body === undefined ? null : JSON.stringify(body),
      timeout: false,
    });
  } catch (error) {
    throw connectionError(error as NodeJS.ErrnoException);
  }
}

async function call<T>(method: "GET" | "POST", path: string, body?: unknown): Promise<T> {
  const reply = await send(method, path, body);

  let parsed: unknown;
  try {
    parsed = await reply.json();
  } catch {
    throw new CliError(`The deployer sent an unreadable answer (HTTP ${reply.status}).`);
  }

  const failed = reply.status >= 400 || (parsed as { ok?: boolean }).ok === false;
  if (failed) {
    const message = (parsed as { message?: string }).message ?? `HTTP ${reply.status}`;
    throw new CliError(message);
  }
  return parsed as T;
}

// `console.log` ignores a reader that closed the pipe, such as `head`, so the command still ends
// with the exit code of its own result. `process.stdout.write` throws EPIPE there.
function print(line: string): void {
  console.log(line);
}

type DeployEvent =
  | { type: "step"; step: string; status: "start" | "done" }
  | { type: "log"; step: string; line: string }
  | { type: "done"; release: string; pending: boolean; message: string }
  | { type: "error"; step: string | null; message: string; hint: string };

async function deploy(): Promise<void> {
  let outcome: DeployEvent | null = null;

  const handle = (event: DeployEvent) => {
    if (event.type === "step" && event.status === "start") print(`==> ${event.step}`);
    if (event.type === "log") print(`    ${event.line}`);
    if (event.type === "done" || event.type === "error") outcome = event;
  };

  // One JSON event per line. A chunk can end in the middle of an event, so the part that is
  // not complete yet waits for the next chunk.
  const reply = await send("POST", "/v1/deploy");
  const chunks = reply.body?.pipeThrough(new TextDecoderStream()) ?? [];
  let unread = "";
  for await (const chunk of chunks) {
    const text = unread + chunk;
    const parsed = Bun.JSONL.parseChunk(text);
    if (parsed.error !== null) throw new CliError("The deployer sent an unreadable answer.");

    for (const event of parsed.values) handle(event as DeployEvent);
    unread = text.slice(parsed.read);
  }

  const result = outcome as DeployEvent | null;
  if (result === null) {
    throw new CliError(
      "The connection closed before the deploy reported a result. Run 'obrador status' to see what happened.",
    );
  }
  if (result.type === "error") {
    const where = result.step === null ? "" : ` at step '${result.step}'`;
    throw new CliError(`Deploy failed${where}: ${result.message}\nNext: ${result.hint}`);
  }
  if (result.type === "done") print(result.message);
}

type Release = {
  id: string;
  status: string;
  createdAt: string;
  port: number | null;
  failedStep?: string;
};

type Status = {
  deployMode: string;
  active: Release | null;
  releases: Release[];
  lastDeploy: { release: string; status: string; failedStep?: string; error?: string } | null;
  running: { operation: string; by: string; since: string } | null;
  pending: Array<{ release: string; requestedAt: string; requestedBy: string }>;
  website: "online" | "offline";
  preview: { enabled: boolean; state: string; restarts: number; lastExit: string | null };
};

function previewText(preview: Status["preview"]): string {
  if (!preview.enabled) return "off";
  if (preview.state === "sleeping") return "sleeping, starts when it is opened";
  if (preview.state === "stopped") return "stopped, 'obrador preview restart' starts it";
  return `${preview.state}, ${preview.restarts} restart(s)`;
}

async function status(options: { json?: boolean }): Promise<void> {
  const current = await call<Status>("GET", "/v1/status");
  if (options.json === true) {
    print(JSON.stringify(current, null, 2));
    return;
  }

  const active = current.active;
  print(
    `Active release: ${active === null ? "none (maintenance page)" : `${active.id} on port ${active.port}`}`,
  );
  if (current.website === "offline") {
    print("Website:        offline, closed by an admin. Only the panel puts it online");
  }
  print(`Deploy mode:    ${current.deployMode}`);
  if (current.running !== null) {
    print(
      `Running now:    ${current.running.operation} by ${current.running.by} since ${current.running.since}`,
    );
  }

  const last = current.lastDeploy;
  if (last !== null) {
    const failure =
      last.status === "failed" ? ` at ${last.failedStep ?? "?"}: ${last.error ?? ""}` : "";
    print(`Last deploy:    ${last.release} ${last.status}${failure}`);
  }
  for (const pending of current.pending) {
    print(`Awaiting approval: ${pending.release} (requested by ${pending.requestedBy})`);
  }

  print(`Preview:        ${previewText(current.preview)}`);

  print("Releases:");
  const newestFirst = [...current.releases].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  for (const release of newestFirst) {
    const detail = release.status === "failed" ? ` (failed at ${release.failedStep ?? "?"})` : "";
    print(`  ${release.status.padEnd(8)} ${release.id}  ${release.createdAt}${detail}`);
  }
}

type LogOptions = { release?: string; deploy?: boolean; preview?: boolean; tail?: string };

async function logs(options: LogOptions): Promise<void> {
  const kind =
    options.preview === true ? "preview" : options.deploy === true ? "deploy" : "release";
  const query = new URLSearchParams({ kind, tail: String(options.tail ?? "200") });
  if (options.release !== undefined) query.set("release", String(options.release));

  const result = await call<{ lines: string[] }>("GET", `/v1/logs?${query}`);
  for (const line of result.lines) print(line);
}

async function simple(method: "GET" | "POST", path: string, body?: unknown): Promise<void> {
  const result = await call<{ message: string }>(method, path, body);
  print(result.message);
}

function requireAction(given: string, expected: string, command: string): void {
  if (given === expected) return;
  throw new CliError(`Unknown action '${given}'. Use: obrador ${command} ${expected}`);
}

type TestAccount = { id: string; role: string; email: string; password: string };

async function testAccounts(method: "GET" | "POST", path: string): Promise<void> {
  const { accounts } = await call<{ accounts: TestAccount[] }>(method, path);
  print("Accounts for the website in the preview. They do not work anywhere else.");
  for (const account of accounts) {
    print(`${account.role}:`);
    print(`  email     ${account.email}`);
    print(`  password  ${account.password}`);
    print(`  user id   ${account.id}`);
  }
  print("If one stops working, run 'obrador preview reset-accounts'.");
}

async function preview(action: string): Promise<void> {
  switch (action) {
    case "restart":
      return simple("POST", "/v1/preview/restart");
    case "accounts":
      return testAccounts("GET", "/v1/preview/accounts");
    case "reset-accounts":
      return testAccounts("POST", "/v1/preview/accounts/reset");
    default:
      throw new CliError(
        `Unknown action '${action}'. Use: obrador preview restart, accounts or reset-accounts`,
      );
  }
}

type EnvListing = { prod: { names: string[] }; dev: { variables: Record<string, string> } };

async function envList(): Promise<void> {
  const listing = await call<EnvListing>("GET", "/v1/env");
  print("Production (names only; values are not available to the agent):");
  for (const name of listing.prod.names) print(`  ${name}`);
  print("Development:");
  for (const [name, value] of Object.entries(listing.dev.variables)) print(`  ${name}=${value}`);
}

const cli = cac("obrador");

cli.command("deploy", "Publish the current commit of branch main").action(deploy);
cli
  .command("status", "Show the active release, the last deploy and the preview")
  .option("--json", "Print the raw status as JSON")
  .action(status);
cli
  .command("logs", "Print a log: the active release by default")
  .option("--release <sha>", "Release id: a full commit SHA or 'seed'")
  .option("--deploy", "The deploy (build) log instead of the release output")
  .option("--preview", "The preview server log")
  .option("--tail <n>", "Number of lines from the end", { default: "200" })
  .action(logs);
cli
  .command("rollback [sha]", "Go back to the previous release, or to the given one")
  .action((sha: string | undefined) =>
    simple("POST", "/v1/rollback", sha === undefined ? {} : { release: sha }),
  );
cli
  .command(
    "preview <action>",
    "preview restart: restart the preview server. preview accounts: show the test accounts. preview reset-accounts: delete every account of the preview and create the test accounts again",
  )
  .action(preview);
cli
  .command(
    "db <action>",
    "db reset-dev: recreate the development database with migrations and seed data",
  )
  .action((action: string) => {
    requireAction(action, "reset-dev", "db");
    return simple("POST", "/v1/db/reset-dev");
  });
cli
  .command("env <action>", "env list: names of the app variables, values only for development")
  .action((action: string) => {
    requireAction(action, "list", "env");
    return envList();
  });
cli.help();
cli.version("0.1.0");

async function main(): Promise<void> {
  cli.parse(process.argv, { run: false });
  if (cli.options.help === true || cli.options.version === true) return;

  if (cli.matchedCommand === undefined) {
    const given = cli.args[0];
    const problem = given === undefined ? "No command given." : `Unknown command '${given}'.`;
    throw new CliError(`${problem} Run 'obrador --help' to list the commands.`);
  }
  await cli.runMatchedCommand();
}

main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : String(error);
  process.stderr.write(`obrador: ${message}\n`);
  process.exit(1);
});
