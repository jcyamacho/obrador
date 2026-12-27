import assert from "node:assert/strict";
import { existsSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "bun:test";
import type { AppEnv, Variables } from "@/app-env.ts";
import { createDeployer, type PanelOperations } from "@/deployer.ts";
import type { DeployEvent } from "@/pipeline/context.ts";
import type { BrowserLink } from "@/t3/session.ts";
import { activeRelease, createDeployLock } from "@/state.ts";
import { createWebsite } from "@/website.ts";
import {
  createHarness,
  type Harness,
  type HarnessOptions,
  isBun,
  seedState,
  SHA_A,
  TEST_ACCOUNTS,
} from "./helpers.ts";

type Setup = {
  deployer: PanelOperations;
  harness: Harness;
  saved: AppEnv[];
  previewRestarts: number[];
  // The calls that start or stop the preview, in order.
  previewCalls: string[];
  previewState(): string;
  // One entry per stop or start of the agent, with the state of the preview at that moment.
  agentCalls: string[];
};

type SetupOptions = HarnessOptions & {
  pairingFails?: boolean;
  modelCredential?: boolean;
  browserLink?: BrowserLink;
  previewEnabled?: boolean;
};

function setup(mode: "auto" | "approve", options: SetupOptions = {}): Setup {
  const harness = createHarness(options);
  const saved: AppEnv[] = [];
  const previewRestarts: number[] = [];
  const previewCalls: string[] = [];
  // As the real preview: running until it is stopped, and sleeping once it is started again.
  let previewState: "running" | "sleeping" | "stopped" = "running";
  const agentCalls: string[] = [];
  let agentState: "running" | "stopped" = "running";

  const deployer = createDeployer({
    pipeline: harness.deps,
    initialDeployMode: mode,
    agentHost: "agent.example.com",
    projectName: "my-site",
    lock: createDeployLock(),
    agent: {
      state: () => agentState,
      stop: async () => {
        agentCalls.push(`stop while the preview is ${previewState}`);
        agentState = "stopped";
      },
      start: async () => {
        agentCalls.push("start");
        agentState = "running";
      },
    },
    website: createWebsite(harness.deps.paths.websiteOfflineFile),
    preview: {
      enabled: options.previewEnabled ?? true,
      start: () => {
        previewCalls.push("start");
        previewState = "sleeping";
      },
      stop: async () => {
        previewCalls.push("stop");
        previewState = "stopped";
      },
      restart: async () => {
        previewRestarts.push(1);
      },
      status: () => ({ state: previewState, pid: 1, restarts: 0, lastExit: null, enabled: true }),
    },
    previewLog: { write: () => undefined },
    testAccounts: {
      read: async () => ({ ok: true, accounts: TEST_ACCOUNTS }),
      reset: async () => ({ ok: true, accounts: TEST_ACCOUNTS }),
    },
    appEnv: {
      load: async (kind): Promise<Variables> =>
        kind === "prod"
          ? { DATABASE_URL: "file:/prod.db", STRIPE_KEY: "sk_live_secret" }
          : { DATABASE_URL: "file:/dev.db" },
    },
    readUserVariables: async () => saved.at(-1) ?? { prod: {}, dev: {} },
    saveUserVariables: async (env) => {
      saved.push(env);
    },
    backupFailures: () => [],
    readMemory: async (previewGroup) => ({
      website: 0,
      agent: 0,
      preview: previewGroup ?? 0,
      services: 0,
    }),
    createPairingLink: async (baseUrl) =>
      options.pairingFails
        ? { kind: "raw", output: "error: not ready" }
        : { kind: "link", url: `${baseUrl}/pair#token=abc` },
    readBrowserLink: async () => options.browserLink ?? "not-linked",
    modelCredentialConfigured: options.modelCredential ?? false,
  });
  return {
    deployer,
    harness,
    saved,
    previewRestarts,
    previewCalls,
    previewState: () => previewState,
    agentCalls,
  };
}

function gate(): { wait: () => Promise<void>; open: () => void } {
  let open: () => void = () => undefined;
  const blocked = new Promise<void>((resolve) => {
    open = resolve;
  });
  return { wait: () => blocked, open };
}

test("a second deploy fails at once while the first is running", async () => {
  const hold = gate();
  const { deployer, harness } = setup("auto", { gate: hold.wait });
  const firstEvents: DeployEvent[] = [];
  const secondEvents: DeployEvent[] = [];

  const first = deployer.deploy("agent", (event) => firstEvents.push(event));
  await deployer.deploy("agent", (event) => secondEvents.push(event));

  assert.equal(secondEvents.length, 1);
  const refusal = secondEvents[0];
  assert.ok(refusal?.type === "error");
  assert.match(refusal.message, /deploy started by agent .* is still running/);
  const rollback = await deployer.rollback(undefined, "agent");
  assert.equal(rollback.ok, false);

  hold.open();
  await first;
  assert.equal(firstEvents.at(-1)?.type, "done");
  const state = await harness.state.read();
  assert.equal(activeRelease(state)?.id, SHA_A);
});

test("a cancelled deploy fails, frees the lock and leaves the live release alone", async () => {
  const hold = gate();
  const { deployer, harness } = setup("auto", { gate: hold.wait });
  const events: DeployEvent[] = [];
  const running = deployer.deploy("agent", (event) => events.push(event));

  const answer = await deployer.cancelRunning("admin@example.com");
  hold.open();
  await running;

  assert.equal(answer.ok, true);
  const last = events.at(-1);
  assert.ok(last?.type === "error");
  assert.equal(last.message, "Cancelled by admin@example.com.");
  assert.equal(activeRelease(await harness.state.read())?.id, "seed");
  assert.equal((await deployer.status()).running, null);
  assert.equal((await deployer.cancelRunning("admin@example.com")).ok, false);
});

test("the lock is released after a failed deploy", async () => {
  const { deployer } = setup("auto", { dirtyTree: true });
  const events: DeployEvent[] = [];

  await deployer.deploy("agent", (event) => events.push(event));
  await deployer.deploy("agent", (event) => events.push(event));

  const messages = events.filter((event) => event.type === "error").map((event) => event.message);
  assert.equal(messages.length, 2);
  for (const message of messages) assert.match(message, /uncommitted/);
});

test("in approve mode a deploy only records a pending request", async () => {
  const { deployer, harness } = setup("approve");
  const events: DeployEvent[] = [];

  await deployer.deploy("agent", (event) => events.push(event));

  const state = await harness.state.read();
  assert.deepEqual(
    state.pending.map((entry) => [entry.release, entry.requestedBy]),
    [[SHA_A, "agent"]],
  );
  assert.equal(activeRelease(state)?.id, "seed");
  assert.deepEqual(
    events.map((event) => event.type),
    ["done"],
  );
  assert.ok(events[0]?.type === "done" && events[0].pending);
  assert.match(events[0].message, /at https:\/\/agent\.example\.com\/_obrador\/approvals;/);
  const built = harness.runner.calls.some((spec) => spec.command === "bun");
  assert.equal(built, false);
});

test("approving a pending request deploys that commit and clears the request", async () => {
  const { deployer, harness } = setup("approve");
  await deployer.deploy("agent", () => undefined);

  const started = await deployer.approve(SHA_A, "admin@example.com");
  assert.ok(started.ok);
  const outcome = await started.finished;

  assert.deepEqual(outcome, { ok: true, release: SHA_A });
  const state = await harness.state.read();
  assert.equal(activeRelease(state)?.id, SHA_A);
  assert.deepEqual(state.pending, []);
});

test("a release that goes live drops the requests made before its own and keeps the newer ones", async () => {
  const older = "1".repeat(40);
  const newer = "2".repeat(40);
  const request = (release: string, day: string) => ({
    release,
    requestedAt: `2026-05-${day}T00:00:00.000Z`,
    requestedBy: "agent",
  });
  const pending = [request(older, "01"), request(SHA_A, "02"), request(newer, "03")];
  const releasesPending = async (harness: Harness) => {
    const state = await harness.state.read();
    return state.pending.map((entry) => entry.release);
  };

  const approved = setup("approve", { initial: { ...seedState(), pending } });
  const started = await approved.deployer.approve(SHA_A, "admin@example.com");
  assert.ok(started.ok);
  await started.finished;
  assert.deepEqual(await releasesPending(approved.harness), [newer]);

  const automatic = setup("auto", { initial: { ...seedState(), pending } });
  await automatic.deployer.deploy("agent", () => undefined);
  assert.deepEqual(await releasesPending(automatic.harness), []);

  const failed = setup("approve", { initial: { ...seedState(), pending }, healthy: false });
  const failing = await failed.deployer.approve(SHA_A, "admin@example.com");
  assert.ok(failing.ok);
  await failing.finished;
  assert.deepEqual(await releasesPending(failed.harness), [older, newer]);
});

test("the website cannot be restarted while another operation runs", async () => {
  const hold = gate();
  const { deployer } = setup("auto", { gate: hold.wait });
  const running = deployer.deploy("agent", () => undefined);

  const refused = await deployer.restartRelease("admin@example.com");
  hold.open();
  await running;

  assert.equal(refused.ok, false);
  assert.match(refused.message, /A deploy started by agent/);
  assert.equal((await deployer.restartRelease("admin@example.com")).ok, true);
  assert.equal((await deployer.status()).running, null);
});

test("a restart starts the current release when it is not running, and sends it the traffic", async () => {
  const { deployer, harness } = setup("auto");
  await harness.releases.stopAll();

  const result = await deployer.restartRelease("admin@example.com");

  assert.equal(result.ok, true);
  const started = harness.releases.started.at(-1);
  assert.equal(started?.id, "seed");
  assert.equal(harness.proxyPorts.at(-1), started?.port);
  assert.equal(activeRelease(await harness.state.read())?.port, started?.port);
});

test("a restart that fails says so and frees the lock", async () => {
  const { deployer, harness } = setup("auto");
  harness.deps.database.ensure = async () => {
    throw new Error("file is not a database");
  };

  const result = await deployer.restartRelease("admin@example.com");

  assert.equal(result.ok, false);
  assert.match(result.message, /could not be restarted: file is not a database/);
  assert.deepEqual(harness.releases.started, []);
  assert.equal((await deployer.status()).running, null);
});

test("a restore says where the data that it replaced is", async () => {
  const { deployer, harness } = setup("auto");
  harness.deps.database.restore = async () => ({
    kind: "backup",
    name: "pre-restore-20260601T120000Z.db.gz",
  });
  const name = `pre-${SHA_A}.db.gz`;
  writeFileSync(join(harness.paths.backups, name), "backup");

  const result = await deployer.restoreBackup(name, "admin@example.com");

  assert.equal(result.ok, true);
  assert.match(result.message, /replaced is in pre-restore-20260601T120000Z\.db\.gz/);
});

test("a commit that is not pending cannot be approved", async () => {
  const { deployer, harness } = setup("approve");

  const started = await deployer.approve(SHA_A, "admin@example.com");

  assert.equal(started.ok, false);
  assert.equal(harness.runner.calls.length, 0);
});

test("rejecting a request removes it without deploying", async () => {
  const { deployer, harness } = setup("approve");
  await deployer.deploy("agent", () => undefined);

  await deployer.reject(SHA_A, "admin@example.com");

  const state = await harness.state.read();
  assert.deepEqual(state.pending, []);
  assert.equal(activeRelease(state)?.id, "seed");
});

test("the env listing has production names and no production values", async () => {
  const { deployer } = setup("auto");

  const listing = await deployer.env();

  assert.deepEqual(listing.prod, { names: ["DATABASE_URL", "STRIPE_KEY"] });
  assert.deepEqual(listing.dev.variables, { DATABASE_URL: "file:/dev.db" });
  assert.equal(JSON.stringify(listing).includes("sk_live_secret"), false);
});

test("reserved and malformed variable names are refused and nothing is saved", async () => {
  const { deployer, saved } = setup("auto");

  const reserved = await deployer.setVariable(
    "prod",
    "DATABASE_URL",
    "file:/data/db/auth/auth.db",
    "admin",
  );
  const malformed = await deployer.setVariable("dev", "BAD NAME", "x", "admin");

  assert.equal(reserved.ok, false);
  assert.equal(malformed.ok, false);
  assert.deepEqual(saved, []);
});

test("a development variable restarts the preview; a production one does not", async () => {
  const { deployer, saved, previewRestarts } = setup("auto");

  await deployer.setVariable("prod", "STRIPE_KEY", "sk", "admin");
  assert.equal(previewRestarts.length, 0);

  await deployer.setVariable("dev", "STRIPE_KEY", "sk_test", "admin");
  assert.equal(previewRestarts.length, 1);
  assert.deepEqual(saved.at(-1), { prod: { STRIPE_KEY: "sk" }, dev: { STRIPE_KEY: "sk_test" } });
});

test("log queries cannot name a path", async () => {
  const { deployer } = setup("auto");

  const result = await deployer.logs({
    kind: "release",
    release: "../../secrets/secrets",
    tail: 10,
  });

  assert.equal(result.ok, false);
});

test("db reset-dev removes the dev database and rebuilds it, all as agent", async () => {
  const { deployer, harness } = setup("auto");

  const result = await deployer.resetDevDatabase("agent");

  assert.equal(result.ok, true);
  const devDb = harness.paths.devDb;
  assert.deepEqual(
    harness.runner.calls.map((spec) => [spec.user, spec.command, ...spec.args]),
    [
      ["agent", "rm", "-f", "--", devDb, `${devDb}-wal`, `${devDb}-shm`],
      ["agent", "bun", "run", "db:migrate"],
      ["agent", "bun", "run", "db:seed"],
    ],
  );
});

test("a failed dev migration is reported and the preview is started again", async () => {
  const { deployer, previewCalls } = setup("auto", {
    failOn: (spec) => isBun(spec, "run", "db:migrate"),
  });

  const result = await deployer.resetDevDatabase("agent");

  assert.equal(result.ok, false);
  assert.match(result.message, /bun run db:migrate/);
  assert.deepEqual(previewCalls, ["stop", "start"]);
});

test("a preview stopped from the panel stays stopped until it is started", async () => {
  const { deployer, previewCalls, previewRestarts, previewState } = setup("auto");

  const stopped = await deployer.stopPreview("admin");
  assert.equal(stopped.ok, true);
  assert.equal(previewState(), "stopped");

  await deployer.setVariable("dev", "STRIPE_KEY", "sk_test", "admin");
  await deployer.resetDevDatabase("agent");
  assert.equal(previewRestarts.length, 0, "a variable change does not restart it");
  assert.equal(previewState(), "stopped", "a database reset does not start it");

  const started = await deployer.startPreview("admin");
  assert.equal(started.ok, true);
  assert.equal(previewCalls.at(-1), "start");
});

test("a stop of the preview is stored until the admin or the agent starts it again", async () => {
  const { deployer, harness } = setup("auto");
  const stored = () => existsSync(harness.paths.previewStopFile);

  await deployer.stopPreview("admin");
  assert.equal(stored(), true);
  await deployer.startPreview("admin");
  assert.equal(stored(), false);

  await deployer.stopPreview("admin");
  await deployer.restartPreview("agent");
  assert.equal(stored(), false);
});

test("the agent starts a stopped preview with a restart", async () => {
  const { deployer, previewRestarts, previewState } = setup("auto");
  await deployer.stopPreview("admin");

  const result = await deployer.restartPreview("agent");

  assert.equal(result.ok, true);
  assert.equal(previewState(), "sleeping");
  assert.equal(previewRestarts.length, 0);
});

test("the memory figures tell the preview apart by the process group of its dev server", async () => {
  const { deployer } = setup("auto");

  // The fake reader reports the group it was given as the preview's memory.
  assert.equal((await deployer.memory())?.preview, 1);
});

test("stopping the agent stops the preview first and makes it available again", async () => {
  const { deployer, harness, agentCalls, previewCalls, previewState } = setup("auto");

  const result = await deployer.stopAgent("admin@example.com");

  assert.equal(result.ok, true);
  assert.deepEqual(agentCalls, ["stop while the preview is stopped"]);
  assert.deepEqual(previewCalls, ["stop", "start"]);
  assert.equal(previewState(), "sleeping");
  assert.equal((await deployer.status()).agent, "stopped");
  assert.equal(harness.proxyRefreshes(), 1);
});

test("a preview stopped from the panel stays stopped when the agent stops", async () => {
  const { deployer, previewCalls, previewState } = setup("auto");
  await deployer.stopPreview("admin@example.com");

  await deployer.stopAgent("admin@example.com");

  assert.equal(previewCalls.includes("start"), false);
  assert.equal(previewState(), "stopped");
});

test("the agent cannot be stopped while a deploy runs", async () => {
  const hold = gate();
  const { deployer, agentCalls } = setup("auto", { gate: hold.wait });

  const running = deployer.deploy("agent", () => undefined);
  const result = await deployer.stopAgent("admin@example.com");
  hold.open();
  await running;

  assert.equal(result.ok, false);
  assert.match(result.message, /deploy started by agent/);
  assert.deepEqual(agentCalls, []);
  assert.equal((await deployer.status()).agent, "running");
});

test("starting the agent takes its host back from the stopped page", async () => {
  const { deployer, harness, agentCalls } = setup("auto");
  await deployer.stopAgent("admin@example.com");

  const result = await deployer.startAgent("admin@example.com");

  assert.equal(result.ok, true);
  assert.equal(agentCalls.at(-1), "start");
  assert.equal((await deployer.status()).agent, "running");
  assert.equal(harness.proxyRefreshes(), 2);
});

test("DEPLOY_MODE applies while no mode is stored, and the stored mode wins once it is", async () => {
  const fromVariable = setup("approve");
  assert.equal((await fromVariable.deployer.status()).deployMode, "approve");

  const stored = setup("approve", { initial: { ...seedState(), deployMode: "auto" } });
  assert.equal((await stored.deployer.status()).deployMode, "auto");
  await stored.deployer.deploy("agent", () => undefined);

  const state = await stored.harness.state.read();
  assert.equal(activeRelease(state)?.id, SHA_A);
  assert.deepEqual(state.pending, []);
});

test("a deploy follows the mode that is set when it is requested", async () => {
  const { deployer, harness } = setup("auto");
  const events: DeployEvent[] = [];

  await deployer.setDeployMode("approve", "admin@example.com");
  await deployer.deploy("agent", (event) => events.push(event));

  const waiting = await harness.state.read();
  assert.deepEqual(
    waiting.pending.map((entry) => entry.release),
    [SHA_A],
  );
  assert.equal(activeRelease(waiting)?.id, "seed");
  assert.equal((await deployer.status()).deployMode, "approve");
  const last = events.at(-1);
  assert.ok(last?.type === "done" && last.pending);
});

test("switching to auto publishes nothing; pending requests wait for an admin", async () => {
  const { deployer, harness } = setup("approve");
  await deployer.deploy("agent", () => undefined);
  const commandsBefore = harness.runner.calls.length;

  const result = await deployer.setDeployMode("auto", "admin@example.com");

  const state = await harness.state.read();
  assert.equal(result.ok, true);
  assert.match(result.message, /1 request\(s\) still wait/);
  assert.equal(state.deployMode, "auto");
  assert.deepEqual(
    state.pending.map((entry) => entry.release),
    [SHA_A],
  );
  assert.equal(activeRelease(state)?.id, "seed");
  assert.equal(harness.runner.calls.length, commandsBefore);

  const started = await deployer.approve(SHA_A, "admin@example.com");
  assert.ok(started.ok);
  await started.finished;
  const after = await harness.state.read();
  assert.equal(activeRelease(after)?.id, SHA_A);
  assert.deepEqual(after.pending, []);
});

test("switching to approve does not stop a deploy that is already running", async () => {
  const hold = gate();
  const { deployer, harness } = setup("auto", { gate: hold.wait });
  const events: DeployEvent[] = [];

  const running = deployer.deploy("agent", (event) => events.push(event));
  await deployer.setDeployMode("approve", "admin@example.com");
  hold.open();
  await running;

  const state = await harness.state.read();
  assert.equal(activeRelease(state)?.id, SHA_A);
  assert.deepEqual(state.pending, []);
  assert.equal(events.at(-1)?.type, "done");
});

const stepsDone = async (deployer: PanelOperations) => {
  const onboarding = await deployer.onboarding();
  return Object.fromEntries(onboarding.steps.map((step) => [step.id, step.done]));
};

test("a new installation shows the getting started steps with only the password done", async () => {
  const { deployer } = setup("auto");

  const onboarding = await deployer.onboarding();

  assert.equal(onboarding.visible, true);
  assert.deepEqual(await stepsDone(deployer), {
    password: true,
    pairing: false,
    credential: false,
    mode: false,
    "first-change": false,
  });
});

test("creating a pairing link completes the pairing step; a failed attempt does not", async () => {
  const failing = setup("auto", { pairingFails: true });
  await failing.deployer.pairingLink("https://agent.example.com");
  assert.equal((await stepsDone(failing.deployer)).pairing, false);

  const working = setup("auto");
  await working.deployer.pairingLink("https://agent.example.com");
  assert.equal((await stepsDone(working.deployer)).pairing, true);
});

const AGENT_URL = "https://agent.example.com";

test("opening the agent in a browser that is not linked leads through a one-time link", async () => {
  const { deployer } = setup("auto", { browserLink: "not-linked" });

  const opening = await deployer.openAgent(AGENT_URL, undefined);

  assert.deepEqual(opening, { kind: "open", url: `${AGENT_URL}/pair#token=abc` });
  assert.equal((await stepsDone(deployer)).pairing, true);
});

test("opening the agent in a linked browser goes straight to it", async () => {
  const { deployer } = setup("auto", { browserLink: "linked" });

  const opening = await deployer.openAgent(AGENT_URL, "t3_session=abc");

  assert.deepEqual(opening, { kind: "open", url: `${AGENT_URL}/` });
  assert.equal((await stepsDone(deployer)).pairing, true);
});

test("an agent that is stopped, starting or gives no link is not opened, and the reason is told", async () => {
  const stopped = setup("auto");
  await stopped.deployer.stopAgent("admin@example.com");
  const starting = setup("auto", { browserLink: "unreachable" });
  const failing = setup("auto", { pairingFails: true });

  const reasons: Array<[Setup, RegExp]> = [
    [stopped, /agent is off/],
    [starting, /does not answer yet/],
    [failing, /error: not ready/],
  ];
  for (const [{ deployer }, reason] of reasons) {
    const opening = await deployer.openAgent(AGENT_URL, undefined);

    assert.ok(opening.kind === "unavailable");
    assert.match(opening.message, reason);
    assert.equal((await stepsDone(deployer)).pairing, false);
  }
});

test("the steps follow what the admin and the agent do", async () => {
  const { deployer } = setup("auto");

  await deployer.confirmModelCredential("admin@example.com");
  await deployer.setDeployMode("auto", "admin@example.com");
  await deployer.deploy("agent", () => undefined);

  assert.deepEqual(await stepsDone(deployer), {
    password: true,
    pairing: false,
    credential: true,
    mode: true,
    "first-change": true,
  });
});

test("hiding and showing the steps is the admin's choice and is stored", async () => {
  const { deployer, harness } = setup("auto");

  await deployer.setOnboardingVisibility("hidden", "admin@example.com");
  assert.equal((await deployer.onboarding()).visible, false);
  assert.equal((await harness.state.read()).onboarding.visibility, "hidden");

  await deployer.setOnboardingVisibility("shown", "admin@example.com");
  assert.equal((await deployer.onboarding()).visible, true);
});

test("without a preview there are no test accounts to read or reset", async () => {
  const off = setup("auto", { previewEnabled: false }).deployer;
  for (const result of [await off.testAccounts(), await off.resetTestAccounts("agent")]) {
    assert.ok(!result.ok);
    assert.match(result.message, /PREVIEW_HOST is not set/);
  }

  const on = setup("auto").deployer;
  assert.deepEqual(await on.testAccounts(), { ok: true, accounts: TEST_ACCOUNTS });
});

test("the website goes offline during a deploy and stays offline after it", async () => {
  const hold = gate();
  const { deployer, harness } = setup("auto", { gate: hold.wait });
  const events: DeployEvent[] = [];

  const running = deployer.deploy("agent", (event) => events.push(event));
  const result = await deployer.takeWebsiteOffline("admin@example.com");
  hold.open();
  await running;

  assert.equal(result.ok, true);
  assert.equal(harness.proxyRefreshes(), 1);
  assert.equal((await deployer.status()).website, "offline");
  const done = events.at(-1);
  assert.ok(done?.type === "done");
  assert.match(done.message, /is live\. The website is offline/);
});

test("the website stays offline after a restart of the deployer, until an admin puts it online", async () => {
  const { deployer, harness } = setup("auto");
  await deployer.takeWebsiteOffline("admin@example.com");

  const afterRestart = createWebsite(harness.deps.paths.websiteOfflineFile);
  assert.equal(afterRestart.state(), "offline");

  await deployer.putWebsiteOnline("admin@example.com");
  assert.equal(afterRestart.state(), "online");
  assert.equal(harness.proxyRefreshes(), 2);
});

test("a failed download of the code tells the admin why and leaves no file", async () => {
  const { deployer, harness } = setup("auto", { failOn: (spec) => spec.args[0] === "archive" });

  const download = await deployer.downloadCode("admin@example.com");

  assert.ok(download.kind === "unavailable");
  assert.match(
    download.message,
    /^The code could not be downloaded: git archive exited with code 1/,
  );
  assert.deepEqual(readdirSync(harness.paths.builds), []);
});

test("the code can be downloaded while a deploy runs", async () => {
  const hold = gate();
  let holding = true;
  const { deployer } = setup("auto", { gate: async () => (holding ? hold.wait() : undefined) });

  const running = deployer.deploy("agent", () => undefined);
  holding = false;
  const download = await deployer.downloadCode("admin@example.com");
  hold.open();
  await running;

  assert.ok(download.kind === "archive");
  assert.equal(download.fileName, "my-site-2026-06-01-aaaaaaaaaa.zip");
  await download.content.cancel();
});
