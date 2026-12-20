import type { JSX } from "hono/jsx/jsx-runtime";
import type { Onboarding, Step } from "@/onboarding.ts";
import type { Place } from "@/panel/layout.tsx";
import type { DeployMode } from "@/state.ts";
import type { PairingResult } from "@/t3/pairing.ts";
import { CheckIcon } from "./icons.tsx";
import { OpenLink } from "./open-link.tsx";
import { PostForm } from "./post-form.tsx";

// A filled disc with a check for a finished step.
function DoneMark(): JSX.Element {
  return (
    <svg class="step-mark" viewBox="0 0 24 24" aria-hidden="true">
      <circle cx="12" cy="12" r="11" fill="currentColor" />
      <path
        d="M7 12.5l3.2 3.2L17 9"
        fill="none"
        stroke="var(--surface)"
        stroke-width="2.6"
        stroke-linecap="round"
        stroke-linejoin="round"
      />
    </svg>
  );
}

// An open ring with the step's number, so the order reads without the titles.
function PendingMark({ position }: { position: number }): JSX.Element {
  return (
    <svg class="step-mark" viewBox="0 0 24 24" aria-hidden="true">
      <circle cx="12" cy="12" r="10.5" fill="none" stroke="currentColor" stroke-width="1.6" />
      <text
        x="12"
        y="16.2"
        text-anchor="middle"
        font-size="11.5"
        font-weight="700"
        fill="currentColor"
      >
        {position}
      </text>
    </svg>
  );
}

export type OnboardingContext = {
  places: readonly Place[];
  deployMode: DeployMode;
  modelCredentialConfigured: boolean;
  // The answer to a pairing link created from this block, shown inside its step.
  pairing: PairingResult | null;
};

function PairingOutcome({ result }: { result: PairingResult | null }): JSX.Element | null {
  if (result === null) return null;
  if (result.kind === "link") {
    return (
      <>
        <p class="link-box">
          <a href={result.url} target="_blank" rel="noopener">
            {result.url}
          </a>
        </p>
        <p>It works once. Open it in the browser you want to link.</p>
      </>
    );
  }
  return (
    <>
      <p>No link was recognized. This is what T3 Code printed:</p>
      <pre>{result.output}</pre>
    </>
  );
}

type CurrentChoiceProps = { mode: DeployMode; chosen: boolean };

// The mode in force. Keeping it changes nothing, so it asks for no confirmation.
function CurrentChoice({ mode, chosen }: CurrentChoiceProps): JSX.Element {
  if (chosen) {
    return (
      <p class="choice-mark">
        <CheckIcon />
        Current choice
      </p>
    );
  }

  const fields: Record<string, string> = mode === "auto" ? { mode, confirm: "yes" } : { mode };
  return (
    <PostForm action="/_obrador/deploy-mode" fields={fields}>
      <button class={mode === "approve" ? "primary" : ""}>
        <CheckIcon />
        Keep this choice
      </button>
    </PostForm>
  );
}

// `chosen` is false while the mode still comes from the installation's configuration.
function ModeChoices({ mode, chosen }: CurrentChoiceProps): JSX.Element {
  return (
    <div class="choices">
      <div class={mode === "approve" ? "choice choice-current" : "choice"}>
        <p>
          <strong>Require approval.</strong> Each deploy waits until you read the diff and approve
          it.
        </p>
        {mode === "approve" ? (
          <CurrentChoice mode={mode} chosen={chosen} />
        ) : (
          <PostForm action="/_obrador/deploy-mode" fields={{ mode: "approve" }}>
            <button class="primary">Require approval</button>
          </PostForm>
        )}
      </div>
      <div class={mode === "auto" ? "choice choice-current" : "choice"}>
        <p>
          <strong>Publish without review.</strong> The agent publishes as soon as it finishes a
          change.
        </p>
        {mode === "auto" ? (
          <CurrentChoice mode={mode} chosen={chosen} />
        ) : (
          <details class="takeover">
            <summary>
              <span class="when-closed">Publish without review</span>
              <span class="when-open">Cancel</span>
            </summary>
            <form method="post" action="/_obrador/deploy-mode">
              <input type="hidden" name="mode" value="auto" />
              <input type="hidden" name="confirm" value="yes" />
              <p class="takeover-title">Publish without review?</p>
              <p>Nobody reads the diff before it reaches production.</p>
              <button class="danger">Yes, turn it on</button>
            </form>
          </details>
        )}
      </div>
    </div>
  );
}

function StepBody({ step, context }: { step: Step; context: OnboardingContext }): JSX.Element {
  const place = (name: string) => context.places.find((entry) => entry.name === name);

  switch (step.id) {
    case "password":
      return <>You are signed in with your own password.</>;
    case "pairing":
      return (
        <>
          <p>
            The agent asks every browser to pair once. Create a one-time link and open it in this
            browser.
          </p>
          <PostForm action="/_obrador/pair" fields={{ from: "start" }}>
            <button class={step.done ? "" : "primary"}>
              {step.done ? "Create another pairing link" : "Create pairing link"}
            </button>
          </PostForm>
          <PairingOutcome result={context.pairing} />
        </>
      );
    case "credential":
      if (context.modelCredentialConfigured) {
        return <>The appliance was started with a model credential.</>;
      }
      if (step.done) return <>You confirmed that the agent is signed in to its model.</>;
      return (
        <>
          <p>
            No credential was set for the appliance. Open the agent and sign in to Claude from its
            interface, then confirm here.
          </p>
          <PostForm action="/_obrador/start/credential">
            <button>I have signed in</button>
          </PostForm>
        </>
      );
    case "mode":
      return <ModeChoices mode={context.deployMode} chosen={step.done} />;
    case "first-change": {
      const agent = place("Agent");
      const preview = place("Preview");
      return (
        <>
          <p>
            Ask the agent for a change. It shows the change in the preview and publishes only when
            you ask it to.
          </p>
          <div class="actions">
            {agent === undefined ? null : <OpenLink href={agent.href}>Open the agent</OpenLink>}
            {preview === undefined ? null : (
              <OpenLink href={preview.href}>Open the preview</OpenLink>
            )}
          </div>
        </>
      );
    }
  }
}

export function onboardingBlock(onboarding: Onboarding, context: OnboardingContext): JSX.Element {
  if (!onboarding.visible) {
    return (
      <p class="show-start">
        <PostForm action="/_obrador/start/show">
          <button class="link">Show the getting started steps</button>
        </PostForm>
      </p>
    );
  }

  const done = onboarding.steps.filter((step) => step.done).length;
  const next = onboarding.steps.findIndex((step) => !step.done);

  return (
    <section class="start" aria-label="Getting started">
      <div class="start-head">
        <h2>Getting started</h2>
        <span class="progress">
          {done} of {onboarding.steps.length} done
        </span>
        <PostForm action="/_obrador/start/hide">
          <button class="link">Hide</button>
        </PostForm>
      </div>
      <div class="meter" aria-hidden="true">
        {onboarding.steps.map((step) => (
          <span class={step.done ? "on" : ""}></span>
        ))}
      </div>
      <ol class="steps">
        {onboarding.steps.map((step, index) => {
          const state = step.done ? "done" : "pending";
          const nextClass = index === next ? " step-next" : "";
          return (
            <li class={`step step-${state}${nextClass}`}>
              {step.done ? <DoneMark /> : <PendingMark position={index + 1} />}
              <span class="step-title">{step.title}</span>
              <div class="step-body">
                <StepBody step={step} context={context} />
              </div>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
