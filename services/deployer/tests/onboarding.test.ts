import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "bun:test";
import { parseConfig } from "@/config.ts";
import { describeOnboarding, onboardingSteps } from "@/onboarding.ts";
import {
  createFileStateStore,
  EMPTY_STATE,
  type ReleaseRecord,
  type State,
  withDeployMode,
  withOnboarding,
} from "@/state.ts";
import { SHA_A, tempDir } from "./helpers.ts";

const NO_CREDENTIAL = { modelCredentialConfigured: false };

function done(state: State, input = NO_CREDENTIAL): Record<string, boolean> {
  return Object.fromEntries(onboardingSteps(state, input).map((step) => [step.id, step.done]));
}

function release(id: string, status: ReleaseRecord["status"]): ReleaseRecord {
  return { id, status, createdAt: "2026-01-01T00:00:00.000Z", port: null, migrations: [] };
}

test("the step that is done in the panel comes before the steps that lead to the agent", () => {
  const order = onboardingSteps(EMPTY_STATE, NO_CREDENTIAL).map((step) => step.id);

  assert.deepEqual(order, ["password", "mode", "pairing", "credential", "first-change"]);
});

test("the password step is always done", () => {
  assert.equal(done(EMPTY_STATE).password, true);
});

test("the pairing step is done once a pairing link was created", () => {
  assert.equal(done(EMPTY_STATE).pairing, false);
  assert.equal(done(withOnboarding(EMPTY_STATE, { pairingLinkCreated: true })).pairing, true);
});

test("the credential step is done with a configured credential or a manual confirmation", () => {
  const confirmed = withOnboarding(EMPTY_STATE, { modelCredentialConfirmed: true });

  assert.equal(done(EMPTY_STATE).credential, false);
  assert.equal(done(EMPTY_STATE, { modelCredentialConfigured: true }).credential, true);
  assert.equal(done(confirmed).credential, true);
});

test("the mode step is done once a mode is stored, whichever it is", () => {
  assert.equal(done(EMPTY_STATE).mode, false);
  assert.equal(done(withDeployMode(EMPTY_STATE, "auto")).mode, true);
  assert.equal(done(withDeployMode(EMPTY_STATE, "approve")).mode, true);
});

test("the first-change step is done once a release other than the seed exists", () => {
  const withReleases = (releases: ReleaseRecord[]): State => ({ ...EMPTY_STATE, releases });

  assert.equal(done(withReleases([release("seed", "active")]))["first-change"], false);
  assert.equal(
    done(withReleases([release("seed", "active"), release(SHA_A, "failed")]))["first-change"],
    false,
  );
  assert.equal(
    done(withReleases([release("seed", "healthy"), release(SHA_A, "active")]))["first-change"],
    true,
  );
});

function allDone(): State {
  const marked = withOnboarding(withDeployMode(EMPTY_STATE, "approve"), {
    pairingLinkCreated: true,
    modelCredentialConfirmed: true,
  });
  return { ...marked, releases: [release(SHA_A, "active")] };
}

test("the block shows until every step is done, unless the admin hid it or asked for it", () => {
  const visible = (state: State) => describeOnboarding(state, NO_CREDENTIAL).visible;

  assert.equal(visible(EMPTY_STATE), true);
  assert.equal(visible(allDone()), false);
  assert.equal(visible(withOnboarding(EMPTY_STATE, { visibility: "hidden" })), false);
  assert.equal(visible(withOnboarding(allDone(), { visibility: "shown" })), true);
});

test("the dismissal and the manual marks survive a restart", async () => {
  const file = join(tempDir(), "releases.json");
  const beforeRestart = createFileStateStore(file);
  await beforeRestart.update((state) =>
    withOnboarding(state, {
      visibility: "hidden",
      pairingLinkCreated: true,
      modelCredentialConfirmed: true,
    }),
  );

  const afterRestart = await createFileStateStore(file).read();

  assert.deepEqual(afterRestart.onboarding, {
    visibility: "hidden",
    pairingLinkCreated: true,
    modelCredentialConfirmed: true,
  });
  assert.equal(describeOnboarding(afterRestart, NO_CREDENTIAL).visible, false);
});

test("a state file written before onboarding existed reads as a fresh start", async () => {
  const file = join(tempDir(), "releases.json");
  writeFileSync(file, JSON.stringify({ releases: [], pending: [], lastDeploy: null }));

  const state = await createFileStateStore(file).read();

  assert.deepEqual(state.onboarding, EMPTY_STATE.onboarding);
});

test("OBRADOR_MODEL_CREDENTIAL=1 tells the deployer that a credential is configured", () => {
  const base = { APP_HOST: "app.example.com", AGENT_HOST: "agent.example.com" };
  const read = (value: string | undefined) => {
    const result = parseConfig({ ...base, OBRADOR_MODEL_CREDENTIAL: value });
    assert.ok(result.ok);
    return result.config.modelCredentialConfigured;
  };

  assert.equal(read(undefined), false);
  assert.equal(read("0"), false);
  assert.equal(read("1"), true);
  assert.equal(parseConfig({ ...base, OBRADOR_MODEL_CREDENTIAL: "sk-ant-secret" }).ok, false);
});
