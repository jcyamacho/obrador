import type { Context } from "hono";
import type { Notice, Place } from "./layout.tsx";

export type PanelSettings = {
  appHost: string;
  agentHost: string;
  previewHost: string | undefined;
  // Undefined when the installation has no name of its own.
  siteName: string | undefined;
  agentGate: "session" | "pairing";
  tlsMode: "off" | "acme";
  // True when the appliance was started with a model credential in its environment.
  modelCredentialConfigured: boolean;
  // True when the parts run as different Unix users, so their memory can be told apart.
  memoryByPart: boolean;
  // The value Traefik puts in the proxy token header of every request for the panel.
  proxyToken: string;
};

export type Scheme = "http" | "https";

export type PanelEnv = {
  Variables: {
    // The scheme the admin's browser used for this request.
    scheme: Scheme;
    // Links to the parts of the installation, built with that scheme.
    places: readonly Place[];
    // Set for a POST: the admin who sent it.
    actor: string;
    // Set for a GET: the result of the action that sent the browser to this page, if any.
    notice: Notice | undefined;
  };
};

export type PanelContext = Context<PanelEnv>;

// The deploy mode has its own block with a control, because an admin can change it here. The
// agent gate comes from the environment and only gets a warning.
export function panelWarnings(settings: Pick<PanelSettings, "agentGate">): string[] {
  const warnings: string[] = [];
  if (settings.agentGate === "pairing") {
    warnings.push(
      "AGENT_GATE=pairing: the agent is not behind the admin login. Anyone with a T3 Code pairing link can reach it.",
    );
  }
  return warnings;
}

export const PREFIX = "/_obrador";
// Links the browser to the agent when it is not linked yet, and then opens the agent.
export const OPEN_AGENT = `${PREFIX}/agent`;

export function installationPlaces(settings: PanelSettings, scheme: Scheme): Place[] {
  const place = (name: string, host: string, path = "/"): Place => ({
    name,
    host,
    href: `${scheme}://${host}${path}`,
  });
  const preview =
    settings.previewHost === undefined ? [] : [place("Preview", settings.previewHost)];

  return [
    place("App", settings.appHost),
    place("Agent", settings.agentHost, OPEN_AGENT),
    ...preview,
  ];
}
