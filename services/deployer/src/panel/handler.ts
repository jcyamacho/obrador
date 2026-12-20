import { createHash, timingSafeEqual } from "node:crypto";
import { hostWithoutPort } from "@/config.ts";
import type { LogKind, PanelOperations, Result } from "@/deployer.ts";
import type { Handler } from "@/http.ts";
import { errorMessage, moduleLogger } from "@/logging.ts";
import { isReleaseId } from "@/release-id.ts";
import { PROXY_TOKEN_HEADER } from "@/proxy/traefik.ts";
import { type PairingResult, pairingBaseUrl } from "@/t3/pairing.ts";
import { type Html, htmlResponse } from "./html.ts";
import { type Notice, type Place, page, type Shell } from "./layout.ts";
import { agentStoppedPage, maintenancePage } from "./maintenance.ts";
import {
  type ApprovalView,
  approvalsPage,
  backupsPage,
  logsPage,
  messagePage,
  onboardingBlock,
  pairingPage,
  releasesPage,
  variablesPage,
} from "./pages.ts";

const log = moduleLogger("panel");
const PREFIX = "/_obrador";
const LOG_TAIL = 500;
const LOG_KINDS: readonly string[] = ["deploy", "release", "preview"];

export type PanelSettings = {
  appHost: string;
  agentHost: string;
  previewHost: string | undefined;
  agentGate: "session" | "pairing";
  tlsMode: "off" | "acme";
  // True when the appliance was started with a model credential in its environment.
  modelCredentialConfigured: boolean;
  // The value Traefik puts in the proxy token header of every request for the panel.
  proxyToken: string;
};

function digest(value: string): Buffer {
  return createHash("sha256").update(value).digest();
}

// The panel port is on loopback, where every local user can connect and set any Host or Origin.
// Only Traefik knows the token, and it adds it after the admin check. Hashing both sides gives
// the constant-time comparison inputs of equal length.
export function cameThroughProxy(request: Request, proxyToken: string): boolean {
  const presented = request.headers.get(PROXY_TOKEN_HEADER);
  if (presented === null) return false;
  return timingSafeEqual(digest(presented), digest(proxyToken));
}

function sameHost(value: string, agentHost: string): boolean {
  return hostWithoutPort(value).toLowerCase() === hostWithoutPort(agentHost).toLowerCase();
}

// A state-changing request must come from a page of the agent host. The session cookie alone
// would also be sent with a form posted from another site.
export function originAllowed(request: Request, agentHost: string): boolean {
  const origin = request.headers.get("origin");
  if (origin === null || !URL.canParse(origin)) return false;
  return sameHost(new URL(origin).host, agentHost);
}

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

type Scheme = "http" | "https";

// Links to the other parts use the scheme the admin's browser used for this request.
export function installationPlaces(settings: PanelSettings, scheme: Scheme): Place[] {
  const place = (name: string, host: string, path: string, current: boolean): Place => ({
    name,
    host,
    href: `${scheme}://${host}${path}`,
    current,
  });
  const preview =
    settings.previewHost === undefined ? [] : [place("Preview", settings.previewHost, "/", false)];

  return [
    place("App", settings.appHost, "/", false),
    place("Agent", settings.agentHost, "/", false),
    ...preview,
    place("Panel", settings.agentHost, `${PREFIX}/`, true),
  ];
}

function redirect(location: string): Response {
  return new Response(null, { status: 303, headers: { location } });
}

export function createPanelHandler(operations: PanelOperations, settings: PanelSettings): Handler {
  const warnings = panelWarnings(settings);

  function schemeOf(request: Request): Scheme {
    const forwarded = request.headers.get("x-forwarded-proto");
    if (forwarded === "https" || forwarded === "http") return forwarded;
    return settings.tlsMode === "acme" ? "https" : "http";
  }

  // Answers one request. `places` are the links to the parts of the installation, built once
  // from the scheme of that request, and every page of the answer gets them from here.
  function answerWith(places: readonly Place[]) {
    async function render(
      current: Shell["current"],
      title: string,
      body: Html,
      extra: { notice?: Notice; refreshSeconds?: number; status?: number } = {},
    ): Promise<Response> {
      const status = await operations.status();
      const shell: Shell = {
        title,
        current,
        places,
        deployMode: status.deployMode,
        warnings,
        pendingCount: status.pending.length,
        notice: extra.notice,
        refreshSeconds: extra.refreshSeconds,
      };
      return htmlResponse(page(shell, body), extra.status ?? 200);
    }

    function noticeOf(result: Result): Notice {
      return { kind: result.ok ? "ok" : "error", message: result.message };
    }

    async function releases(
      notice?: Notice,
      pairing: PairingResult | null = null,
    ): Promise<Response> {
      const status = await operations.status();
      const onboarding = await operations.onboarding();
      const start = onboardingBlock(onboarding, {
        places,
        deployMode: status.deployMode,
        modelCredentialConfigured: settings.modelCredentialConfigured,
        pairing,
      });
      const refreshSeconds = status.running === null ? undefined : 5;
      const media = await operations.mediaUsage();
      return render("releases", "Releases", releasesPage(status, start, media), {
        ...(notice === undefined ? {} : { notice }),
        ...(refreshSeconds === undefined ? {} : { refreshSeconds }),
      });
    }

    async function logs(url: URL): Promise<Response> {
      const requestedKind = url.searchParams.get("kind") ?? "deploy";
      const kind = (LOG_KINDS.includes(requestedKind) ? requestedKind : "deploy") as LogKind;
      const requested = url.searchParams.get("release");
      const release = requested !== null && isReleaseId(requested) ? requested : undefined;

      const result = await operations.logs({ kind, release, tail: LOG_TAIL });
      const status = await operations.status();
      const view = result.ok
        ? { kind, release: result.release, lines: result.lines, message: null }
        : { kind, release: release ?? null, lines: [], message: result.message };
      const refreshSeconds = status.running === null ? undefined : 3;
      return render(
        "logs",
        "Logs",
        logsPage(view),
        refreshSeconds === undefined ? {} : { refreshSeconds },
      );
    }

    async function approvals(notice?: Notice): Promise<Response> {
      const status = await operations.status();
      const views: ApprovalView[] = [];
      for (const pending of status.pending) {
        try {
          const diff = await operations.approvalDiff(pending.release);
          views.push({ pending, diff, diffError: null });
        } catch (error) {
          views.push({ pending, diff: null, diffError: errorMessage(error) });
        }
      }
      const body = approvalsPage(views, status.active?.id ?? null);
      return render("approvals", "Approvals", body, notice === undefined ? {} : { notice });
    }

    async function variables(notice?: Notice): Promise<Response> {
      const listing = await operations.env();
      const user = await operations.userVariables();
      const status = await operations.status();
      const body = variablesPage(listing, user, status.active !== null);
      return render("variables", "Variables", body, notice === undefined ? {} : { notice });
    }

    async function backups(notice?: Notice): Promise<Response> {
      const list = await operations.backups();
      return render(
        "backups",
        "Backups",
        backupsPage(list),
        notice === undefined ? {} : { notice },
      );
    }

    async function post(path: string, request: Request, actor: string): Promise<Response> {
      const text = await request.text();
      const form = new URLSearchParams(text);
      const field = (name: string) => form.get(name) ?? "";
      const release = field("release");
      const env = field("env");
      const badRelease: Notice = { kind: "error", message: "That is not a release id." };
      const badEnv: Notice = {
        kind: "error",
        message: "Choose the production or the development environment.",
      };

      switch (path) {
        case "/rollback": {
          if (!isReleaseId(release)) return releases(badRelease);
          const result = await operations.rollback(release, actor);
          return releases(noticeOf(result));
        }
        case "/approvals/approve": {
          if (!isReleaseId(release)) return approvals(badRelease);
          const started = await operations.approve(release, actor);
          if (!started.ok) return approvals({ kind: "error", message: started.message });
          // The deploy keeps running in the background; the log page follows it.
          started.finished.catch((error) =>
            log.error("Approved deploy failed: {message}", { message: errorMessage(error) }),
          );
          return redirect(`${PREFIX}/logs?kind=deploy&release=${release}`);
        }
        case "/approvals/reject": {
          if (!isReleaseId(release)) return approvals(badRelease);
          const result = await operations.reject(release, actor);
          return approvals(noticeOf(result));
        }
        case "/env/set": {
          if (env !== "prod" && env !== "dev") return variables(badEnv);
          // Browsers send CRLF line breaks in form fields.
          const value = field("value").replaceAll("\r\n", "\n");
          const result = await operations.setVariable(env, field("name").trim(), value, actor);
          return variables(noticeOf(result));
        }
        case "/env/delete": {
          if (env !== "prod" && env !== "dev") return variables(badEnv);
          const result = await operations.deleteVariable(env, field("name"), actor);
          return variables(noticeOf(result));
        }
        case "/release/restart": {
          const result = await operations.restartRelease(actor);
          return variables(noticeOf(result));
        }
        case "/preview/stop": {
          const result = await operations.stopPreview(actor);
          return releases(noticeOf(result));
        }
        case "/preview/start": {
          const result = await operations.startPreview(actor);
          return releases(noticeOf(result));
        }
        case "/agent/stop": {
          const result = await operations.stopAgent(actor);
          return releases(noticeOf(result));
        }
        case "/agent/start": {
          const result = await operations.startAgent(actor);
          return releases(noticeOf(result));
        }
        case "/backups/restore": {
          if (field("confirm") !== "yes") {
            return backups({ kind: "error", message: "Tick the confirmation box to restore." });
          }
          const result = await operations.restoreBackup(field("name"), actor);
          return backups(noticeOf(result));
        }
        case "/deploy-mode": {
          const mode = field("mode");
          if (mode !== "auto" && mode !== "approve") {
            return releases({ kind: "error", message: "Choose automatic publishing or approval." });
          }
          // Switching to `auto` removes the review step, so the page asks once more first.
          if (mode === "auto" && field("confirm") !== "yes") {
            return releases({
              kind: "error",
              message: "Confirm the switch to automatic publishing with the control at the top.",
            });
          }
          const result = await operations.setDeployMode(mode, actor);
          return releases(noticeOf(result));
        }
        case "/start/hide":
        case "/start/show": {
          const visibility = path === "/start/hide" ? "hidden" : "shown";
          const result = await operations.setOnboardingVisibility(visibility, actor);
          return releases(noticeOf(result));
        }
        case "/start/credential": {
          const result = await operations.confirmModelCredential(actor);
          return releases(noticeOf(result));
        }
        case "/pair": {
          const baseUrl = pairingBaseUrl(settings.agentHost, schemeOf(request));
          const result = await operations.pairingLink(baseUrl);
          log.info("Pairing link requested by {actor}", { actor });
          // Asked from the getting started block: the admin stays on the home page.
          if (field("from") === "start") return releases(undefined, result);
          return render("pair", "Link this browser", pairingPage(result));
        }
        default:
          return render(
            "releases",
            "Not found",
            messagePage("Not found", "This page does not exist."),
            {
              status: 404,
            },
          );
      }
    }

    async function get(path: string, url: URL): Promise<Response> {
      switch (path) {
        case "":
        case "/":
          return releases();
        case "/logs":
          return logs(url);
        case "/approvals":
          return approvals();
        case "/env":
          return variables();
        case "/backups":
          return backups();
        case "/pair":
          return render("pair", "Link this browser", pairingPage(null));
        default:
          return render(
            "releases",
            "Not found",
            messagePage("Not found", "This page does not exist."),
            {
              status: 404,
            },
          );
      }
    }

    async function answer(request: Request, url: URL): Promise<Response> {
      const path = url.pathname.slice(PREFIX.length);
      if (request.method === "GET" || request.method === "HEAD") return get(path, url);
      if (request.method !== "POST") return new Response("Method not allowed.\n", { status: 405 });

      const actor = request.headers.get("x-auth-user-email") ?? "unknown admin";
      if (!originAllowed(request, settings.agentHost)) {
        log.warn("Rejected POST {path} from origin {origin}", {
          path,
          origin: request.headers.get("origin"),
        });
        const body = messagePage(
          "Request refused",
          "This action must be sent from the panel itself.",
        );
        return render("releases", "Request refused", body, { status: 403 });
      }

      log.info("{actor} posted {path}", { actor, path });
      return post(path, request, actor);
    }

    return answer;
  }

  return async (request) => {
    const url = new URL(request.url);
    if (url.pathname === `${PREFIX}/healthz`) return new Response("ok\n");

    const underPanel = url.pathname === PREFIX || url.pathname.startsWith(`${PREFIX}/`);
    if (underPanel && !cameThroughProxy(request, settings.proxyToken)) {
      log.warn("Refused {method} {path}: it did not come through the proxy", {
        method: request.method,
        path: url.pathname,
      });
      return new Response("Forbidden.\n", { status: 403 });
    }

    const host = request.headers.get("host") ?? "";
    const onAgentHost = sameHost(host, settings.agentHost);
    // While the agent is stopped, Traefik sends the rest of the agent host here.
    if (!underPanel && onAgentHost) return htmlResponse(agentStoppedPage(), 503);
    // Traefik's failover sends requests for the app host here with their original path. Only the
    // agent host, which sits behind the admin check, may reach the panel.
    if (!underPanel || !onAgentHost) {
      return htmlResponse(maintenancePage(settings.agentHost), 503);
    }

    // Read only now: after the token check this header comes from Traefik, not from a caller.
    const places = installationPlaces(settings, schemeOf(request));
    const answer = answerWith(places);
    return answer(request, url);
  };
}
