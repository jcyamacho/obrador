import type { State } from "./state.ts";

export type StepId = "password" | "pairing" | "credential" | "mode" | "first-change";

export type Step = { id: StepId; title: string; done: boolean };

export type OnboardingInput = {
  // True when the appliance was started with a model credential in its environment.
  modelCredentialConfigured: boolean;
};

export type Onboarding = { visible: boolean; steps: Step[] };

// The first-run steps and whether each one is done, from the stored state and the configuration.
export function onboardingSteps(state: State, input: OnboardingInput): Step[] {
  const { onboarding } = state;
  const hasOwnRelease = state.releases.some(
    (release) => release.id !== "seed" && release.status !== "failed",
  );

  return [
    // The auth gate sends an admin here only after the initial password was changed.
    { id: "password", title: "Change the initial password", done: true },
    // What happens in the panel comes first. The pairing link leads to the agent, and the steps
    // after it happen there.
    { id: "mode", title: "Choose how changes are published", done: state.deployMode !== null },
    // T3 Code 0.1.17 offers no signal the deployer could confirm for "a browser is paired", so
    // the step counts as done once a pairing link was created here.
    { id: "pairing", title: "Link this browser to the agent", done: onboarding.pairingLinkCreated },
    {
      id: "credential",
      title: "Give the agent a model credential",
      done: input.modelCredentialConfigured || onboarding.modelCredentialConfirmed,
    },
    { id: "first-change", title: "Make the first change", done: hasOwnRelease },
  ];
}

// Shown until every step is done, unless the admin hid it or asked to see it again.
export function onboardingVisible(state: State, steps: readonly Step[]): boolean {
  const { visibility } = state.onboarding;
  if (visibility === "hidden") return false;
  if (visibility === "shown") return true;
  return steps.some((step) => !step.done);
}

export function describeOnboarding(state: State, input: OnboardingInput): Onboarding {
  const steps = onboardingSteps(state, input);
  return { visible: onboardingVisible(state, steps), steps };
}
