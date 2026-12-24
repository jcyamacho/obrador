import type { Child } from "hono/jsx";
import type { JSX } from "hono/jsx/jsx-runtime";
import type { Status } from "@/deployer.ts";
import type { Place } from "@/panel/layout.tsx";
import type { PairingResult } from "@/t3/pairing.ts";
import {
  AgentIcon,
  CancelIcon,
  KeyIcon,
  LinkIcon,
  OpenIcon,
  PreviewIcon,
  StartIcon,
  StopIcon,
} from "./icons.tsx";
import { OpenLink } from "./open-link.tsx";
import { PairingOutcome } from "./pairing.tsx";
import { PostForm } from "./post-form.tsx";
import { StateBadge } from "./state-badge.tsx";

type PartProps = {
  name: string;
  icon: JSX.Element;
  badge: JSX.Element;
  // True while the part is off or not set up.
  idle: boolean;
  what: Child;
  place: Place | undefined;
  // The answer to an action of this card.
  answer?: Child;
  // The controls that lead to the part. They stay on the left.
  links?: Child;
  // The control that turns the part on or off. It stays on the right.
  power?: Child;
};

// A card keeps each control in the same place in every state, so a control changes its look
// when the state changes, never its position.
function Part(props: PartProps): JSX.Element {
  const { name, icon, badge, idle, what, place, answer, links, power } = props;
  return (
    <article class={idle ? "part part-idle" : "part"}>
      <div class="part-head">
        <h2>
          {icon}
          {name}
        </h2>
        {badge}
      </div>
      <p class="part-what">{what}</p>
      {place === undefined ? null : <p class="host">{place.host}</p>}
      {answer}
      {power === undefined ? null : (
        <div class="part-actions">
          {links}
          <div class="part-power">{power}</div>
        </div>
      )}
    </article>
  );
}

type OpenProps = { place: Place | undefined; label: string; on: boolean };

// While the part is off, its link stays in place and is switched off.
function Open({ place, label, on }: OpenProps): JSX.Element | null {
  if (place === undefined) return null;
  if (!on) {
    return (
      <button type="button" disabled aria-label={label}>
        <OpenIcon />
        Open
      </button>
    );
  }
  return (
    <OpenLink href={place.href} primary={true} label={label}>
      Open
    </OpenLink>
  );
}

// The accounts exist also while the preview is off, so this link never changes.
function TestAccountsLink(): JSX.Element {
  return (
    <a class="button" href="/_obrador/preview-accounts">
      <KeyIcon />
      Test accounts
    </a>
  );
}

type StartProps = { action: string; label: string };

function Start({ action, label }: StartProps): JSX.Element {
  return (
    <PostForm action={action}>
      <button class="primary" aria-label={label}>
        <StartIcon />
        Start
      </button>
    </PostForm>
  );
}

type PartCardProps = { status: Status; place: Place | undefined };

type AgentLinksProps = { place: Place | undefined; pairing: PairingResult | null };

// Opening the agent links this browser by itself. While the link for another device is shown, the
// control that asked for it goes back to the card without it.
function AgentLinks({ place, pairing }: AgentLinksProps): JSX.Element {
  return (
    <>
      <Open place={place} label="Open the agent" on={true} />
      {pairing?.kind === "link" ? (
        <a class="button" href="/_obrador/" aria-label="Close the link">
          <CancelIcon />
          Close
        </a>
      ) : (
        <PostForm action="/_obrador/pair">
          <button>
            <LinkIcon />
            Link another device
          </button>
        </PostForm>
      )}
    </>
  );
}

type AgentCardProps = PartCardProps & { pairing: PairingResult | null };

export function AgentCard({ status, place, pairing }: AgentCardProps): JSX.Element {
  if (status.agent === "stopped") {
    return (
      <Part
        name="Agent"
        icon={<AgentIcon />}
        badge={<StateBadge visual="stopped" />}
        idle={true}
        what="The agent is off. Start it to ask for changes."
        place={place}
        links={
          <>
            <Open place={place} label="Open the agent" on={false} />
            <button type="button" disabled>
              <LinkIcon />
              Link another device
            </button>
          </>
        }
        power={<Start action="/_obrador/agent/start" label="Start the agent" />}
      />
    );
  }

  return (
    <Part
      name="Agent"
      icon={<AgentIcon />}
      badge={<StateBadge visual="active" label="Running" />}
      idle={false}
      what="Ask it for changes to your website."
      place={place}
      answer={pairing === null ? null : <PairingOutcome result={pairing} />}
      links={<AgentLinks place={place} pairing={pairing} />}
      power={
        <details class="takeover">
          <summary>
            <span class="when-closed">
              <StopIcon />
              Stop
            </span>
            <span class="when-open">
              <CancelIcon />
              Cancel
            </span>
          </summary>
          <form method="post" action="/_obrador/agent/stop">
            <p class="takeover-title">Stop the agent?</p>
            <p>
              This ends the tasks that the agent is running and frees its memory. The agent stays
              off until you start it again.
            </p>
            <button class="danger">
              <StopIcon />
              Yes, stop the agent
            </button>
          </form>
        </details>
      }
    />
  );
}

function PreviewBadge({ state }: { state: "sleeping" | "running" | "waiting" | "starting" }) {
  switch (state) {
    case "sleeping":
      return <StateBadge visual="healthy" label="Sleeping" />;
    case "running":
      return <StateBadge visual="active" label="Running" />;
    case "waiting":
      return <StateBadge visual="failed" label="Restarting" />;
    case "starting":
      return <StateBadge visual="pending" label="Starting" />;
  }
}

export function PreviewCard({ status, place }: PartCardProps): JSX.Element {
  const { preview } = status;

  if (!preview.enabled) {
    return (
      <Part
        name="Preview"
        icon={<PreviewIcon />}
        badge={<StateBadge visual="stopped" label="Not set up" />}
        idle={true}
        what="This installation has no preview host, so changes cannot be seen before they are published."
        place={undefined}
      />
    );
  }

  if (preview.state === "stopped") {
    return (
      <Part
        name="Preview"
        icon={<PreviewIcon />}
        badge={<StateBadge visual="stopped" />}
        idle={true}
        what="The preview is off and refuses connections. Start it to see changes."
        place={place}
        links={
          <>
            <Open place={place} label="Open the preview" on={false} />
            <TestAccountsLink />
          </>
        }
        power={<Start action="/_obrador/preview/start" label="Start the preview" />}
      />
    );
  }

  const what =
    preview.state === "sleeping" ? (
      "It holds no memory now and starts when someone opens it."
    ) : preview.state === "waiting" ? (
      <>
        The dev server stopped and starts again shortly.{" "}
        <a href="/_obrador/logs?kind=preview">Read its log</a>.
      </>
    ) : (
      "See the agent's changes before they are published."
    );
  return (
    <Part
      name="Preview"
      icon={<PreviewIcon />}
      badge={<PreviewBadge state={preview.state} />}
      idle={false}
      what={what}
      place={place}
      links={
        <>
          <Open place={place} label="Open the preview" on={true} />
          <TestAccountsLink />
        </>
      }
      power={
        <PostForm action="/_obrador/preview/stop">
          <button aria-label="Stop the preview">
            <StopIcon />
            Stop
          </button>
        </PostForm>
      }
    />
  );
}
