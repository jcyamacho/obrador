import { mkdir } from "node:fs/promises";
import { dirname } from "node:path";
import { hostWithoutPort } from "@/config.ts";
import { writeFileAtomic } from "@/files.ts";

export type ProxyState = {
  appHost: string;
  agentHost: string;
  previewHost: string | undefined;
  agentGate: "session" | "pairing";
  tlsMode: "off" | "acme";
  deployerPort: number;
  // Secret that Traefik adds to requests for the panel. It proves to the deployer that a
  // request passed the admin check and did not come straight from a local process.
  panelToken: string;
  // Port of the active release, or null when no release can serve.
  activePort: number | null;
  // True while an admin has stopped the agent in the panel.
  agentStopped: boolean;
  // True while an admin keeps the website offline in the panel.
  websiteOffline: boolean;
};

type Router = {
  rule: string;
  priority: number;
  service: string;
  middlewares?: string[];
  entryPoints?: string[];
  tls?: { certResolver: string };
};

type LoadBalancer = {
  loadBalancer: {
    servers: Array<{ url: string }>;
    healthCheck?: { path: string; interval: string; timeout: string };
  };
};

type Failover = { failover: { service: string; fallback: string } };

export type DynamicConfig = {
  http: {
    middlewares: Record<string, unknown>;
    routers: Record<string, Router>;
    services: Record<string, LoadBalancer | Failover>;
  };
};

const AUTH_URL = "http://127.0.0.1:4100";
const T3CODE_URL = "http://127.0.0.1:4300";
const PREVIEW_URL = "http://127.0.0.1:5173";
const MEDIA_URL = "http://127.0.0.1:4400";
const ADMIN_ONLY = ["noindex", "admin-only"];
const PREVIEW_ONLY = ["noindex", "preview-pass"];
// The types of the website's files and pages that shrink when they are compressed. Any other type
// passes through untouched, because Traefik holds back the start of a response that it could
// compress, and that would delay a stream of small events.
const COMPRESSED_TYPES = [
  "text/html",
  "text/css",
  "text/javascript",
  "application/javascript",
  "application/json",
  "application/manifest+json",
  "application/xml",
  "text/xml",
  "text/plain",
  "image/svg+xml",
];
export const PROXY_TOKEN_HEADER = "X-Obrador-Proxy-Token";

function hostRule(host: string): string {
  // Host() matches the name only; a port in the configured value is for links.
  return `Host(\`${hostWithoutPort(host)}\`)`;
}

// Matches every request that the services take for one of `host`. They read X-Forwarded-Host, and
// behind a platform's proxy a client can send that header itself, with another host in `Host`.
function servedAsRule(host: string): string {
  const name = hostWithoutPort(host).replaceAll(".", "\\.");
  return `(${hostRule(host)} || HeaderRegexp(\`X-Forwarded-Host\`, \`(?i)^${name}(:[0-9]+)?$\`))`;
}

// From outside, everything on the preview host needs the pass, also the shared services: the
// test accounts and the images of the preview are for admins only. The only exception is the
// address that gives the pass.
function previewRouters(host: string): Record<string, Router> {
  return {
    "preview-enter": {
      rule: `${hostRule(host)} && Path(\`/_auth/preview/enter\`)`,
      priority: 950,
      service: "auth",
    },
    "preview-auth": {
      rule: `${servedAsRule(host)} && PathPrefix(\`/_auth\`)`,
      priority: 940,
      middlewares: PREVIEW_ONLY,
      service: "auth",
    },
    "preview-media": {
      rule: `${servedAsRule(host)} && PathPrefix(\`/_media\`)`,
      priority: 860,
      middlewares: PREVIEW_ONLY,
      service: "media",
    },
    preview: {
      rule: hostRule(host),
      priority: 600,
      middlewares: PREVIEW_ONLY,
      service: "preview",
    },
  };
}

function server(url: string): LoadBalancer {
  return { loadBalancer: { servers: [{ url }] } };
}

export function buildDynamicConfig(state: ProxyState): DynamicConfig {
  const servesRelease = state.activePort !== null && !state.websiteOffline;
  const hasPreview = state.previewHost !== undefined;
  const tls =
    state.tlsMode === "acme" ? { entryPoints: ["websecure"], tls: { certResolver: "le" } } : {};
  const agentMiddlewares = state.agentGate === "pairing" ? {} : { middlewares: ADMIN_ONLY };

  const forPreview = state.previewHost === undefined ? {} : previewRouters(state.previewHost);

  const plainRouters: Record<string, Router> = {
    "auth-verify": {
      rule: "PathPrefix(`/_auth/verify`)",
      priority: 1000,
      middlewares: ["local-only"],
      service: "auth",
    },
    auth: { rule: "PathPrefix(`/_auth`)", priority: 900, service: "auth" },
    // The media service authorizes each request itself, so this router has no admin check: the
    // images of the app are public and any signed-in user uploads.
    // While the website is offline there is no such router, so its images are closed with it.
    ...(state.websiteOffline
      ? {}
      : {
          media: {
            rule: `${hostRule(state.appHost)} && PathPrefix(\`/_media\`)`,
            priority: 850,
            service: "media",
          },
        }),
    panel: {
      rule: `${hostRule(state.agentHost)} && PathPrefix(\`/_obrador\`)`,
      priority: 800,
      // The token comes after the admin check, so only requests that passed it carry it.
      middlewares: [...ADMIN_ONLY, "panel-proxy-token"],
      service: "deployer",
    },
    // While the agent is stopped, the deployer answers on its host with a page that links to
    // the panel.
    agent: {
      rule: hostRule(state.agentHost),
      priority: 700,
      ...agentMiddlewares,
      service: state.agentStopped ? "deployer" : "t3code",
    },
    ...forPreview,
    // A middleware belongs to a router, so the path can only be rewritten when the router points
    // straight at the maintenance service. During failover the deployer receives the original
    // path and answers every request for another host with the maintenance page.
    app: servesRelease
      ? {
          rule: hostRule(state.appHost),
          priority: 500,
          middlewares: ["compress"],
          service: "app",
        }
      : {
          rule: hostRule(state.appHost),
          priority: 500,
          middlewares: ["maintenance-path"],
          service: "maintenance",
        },
  };
  const routers = Object.fromEntries(
    Object.entries(plainRouters).map(([name, router]) => [name, { ...router, ...tls }]),
  );

  const deployerUrl = `http://127.0.0.1:${state.deployerPort}`;
  const services: Record<string, LoadBalancer | Failover> = {
    auth: server(AUTH_URL),
    deployer: server(deployerUrl),
    t3code: server(T3CODE_URL),
    media: server(MEDIA_URL),
    ...(hasPreview ? { preview: server(PREVIEW_URL) } : {}),
    maintenance: server(deployerUrl),
    ...(servesRelease
      ? {
          app: { failover: { service: "app-current", fallback: "maintenance" } },
          "app-current": {
            loadBalancer: {
              servers: [{ url: `http://127.0.0.1:${state.activePort}` }],
              healthCheck: { path: "/healthz", interval: "5s", timeout: "3s" },
            },
          },
        }
      : {}),
  };

  // With TLS off, the platform's proxy terminates TLS and its X-Forwarded-Proto must reach the
  // auth server. With acme, Traefik is the edge and forwarded headers come from the client.
  const trustForwarded = state.tlsMode === "off" ? { trustForwardHeader: true } : {};
  const middlewares = {
    "local-only": { ipAllowList: { sourceRange: ["127.0.0.1/32"] } },
    "admin-only": {
      forwardAuth: {
        address: `${AUTH_URL}/_auth/verify?role=admin`,
        authResponseHeaders: ["X-Auth-User-Id", "X-Auth-User-Email", "X-Auth-User-Role"],
        ...trustForwarded,
      },
    },
    // An admin's pass opens the preview. It is not the website's session there, so the website
    // can be seen signed out or as any user. No identity headers: the pass says nothing about who
    // is signed in to the website.
    ...(hasPreview
      ? {
          "preview-pass": {
            forwardAuth: { address: `${AUTH_URL}/_auth/verify/preview`, ...trustForwarded },
          },
        }
      : {}),
    noindex: { headers: { customResponseHeaders: { "X-Robots-Tag": "noindex" } } },
    compress: { compress: { includedContentTypes: COMPRESSED_TYPES } },
    "maintenance-path": { replacePath: { path: "/_maintenance" } },
    // Traefik replaces any value the client sent for this header.
    "panel-proxy-token": {
      headers: { customRequestHeaders: { [PROXY_TOKEN_HEADER]: state.panelToken } },
    },
  };

  return { http: { middlewares, routers, services } };
}

export function renderDynamicConfig(state: ProxyState): string {
  const header = "# Generated by the Obrador deployer. Changes are overwritten.\n";
  // A JSON copy shares no objects, so repeated values are written out in full: no YAML anchors
  // in a file people read.
  const config: unknown = JSON.parse(JSON.stringify(buildDynamicConfig(state)));
  const body = Bun.YAML.stringify(config, null, 2);
  return `${header}${body}\n`;
}

export interface TrafficProxy {
  apply(activePort: number | null): Promise<void>;
  // Writes the configuration again with the same active port, after an admin turns the agent or
  // the website on or off.
  refresh(): Promise<void>;
}

// What an admin turned off in the panel.
export type Switches = Pick<ProxyState, "agentStopped" | "websiteOffline">;

export function createProxy(
  file: string,
  base: Omit<ProxyState, "activePort" | keyof Switches>,
  switches: () => Switches,
): TrafficProxy {
  let lastPort: number | null = null;
  let queue: Promise<void> = Promise.resolve();

  async function writeNow(): Promise<void> {
    const state = { ...base, activePort: lastPort, ...switches() };
    const content = renderDynamicConfig(state);
    await mkdir(dirname(file), { recursive: true });
    // Traefik watches the directory; the rename makes it see a complete file or the old one.
    // The file holds the panel token: mode 0600 and owner `obrador` keep it from the agent,
    // which could otherwise send it to the panel port and skip the admin check.
    await writeFileAtomic(file, content, { mode: 0o600 });
  }

  // An admin can take the website offline while a deploy switches the traffic. One write at a time,
  // each with the state of its moment, so an older state never replaces a newer one.
  function write(): Promise<void> {
    const result = queue.then(writeNow);
    queue = result.catch(() => undefined);
    return result;
  }

  return {
    async apply(activePort) {
      lastPort = activePort;
      await write();
    },
    refresh: write,
  };
}
