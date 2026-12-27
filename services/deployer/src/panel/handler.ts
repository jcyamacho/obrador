import { createHash, timingSafeEqual } from "node:crypto";
import { Hono } from "hono";
import { csrf } from "hono/csrf";
import { HTTPException } from "hono/http-exception";
import { secureHeaders } from "hono/secure-headers";
import { validator } from "hono/validator";
import { hostWithoutPort } from "@/config.ts";
import type { PanelOperations, Result } from "@/deployer.ts";
import { errorMessage, moduleLogger } from "@/logging.ts";
import { PROXY_TOKEN_HEADER } from "@/proxy/traefik.ts";
import { pairingBaseUrl } from "@/t3/pairing.ts";
import {
  installationPlaces,
  type PanelContext,
  type PanelEnv,
  type PanelSettings,
  PREFIX,
  type Scheme,
} from "./context.ts";
import { createFlash } from "./flash.ts";
import {
  deleteVariableForm,
  deployModeForm,
  form,
  logsQuery,
  releaseForm,
  restoreForm,
  setVariableForm,
} from "./forms.ts";
import type { Notice } from "./layout.tsx";
import { agentStoppedPage, maintenancePage, websiteOfflinePage } from "./maintenance.tsx";
import { createPairingAnswers } from "./pairing-answers.ts";
import { documents } from "./renderer.tsx";
import { PANEL_SCRIPT_SOURCE } from "./script.ts";
import { createViews } from "./views.ts";

const log = moduleLogger("panel");
const OVERVIEW = `${PREFIX}/`;
const APPROVALS = `${PREFIX}/approvals`;
const VARIABLES = `${PREFIX}/env`;
const BACKUPS = `${PREFIX}/backups`;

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

// The pages carry their styles, their icon and their script inline, and only that script runs.
// Traefik owns the transport, so this server sends no transport policy of its own.
const protectiveHeaders = secureHeaders({
  contentSecurityPolicy: {
    defaultSrc: ["'none'"],
    scriptSrc: [PANEL_SCRIPT_SOURCE],
    connectSrc: ["'self'"],
    styleSrc: ["'unsafe-inline'"],
    imgSrc: ["data:"],
    formAction: ["'self'"],
    baseUri: ["'none'"],
    frameAncestors: ["'none'"],
  },
  referrerPolicy: "same-origin",
  xFrameOptions: "DENY",
  strictTransportSecurity: false,
});

function actorOf(c: PanelContext): string {
  return c.req.header("x-auth-user-email") ?? "unknown admin";
}

function noticeOf(result: Result): Notice {
  return { kind: result.ok ? "ok" : "error", message: result.message };
}

export function createPanelHandler(
  operations: PanelOperations,
  settings: PanelSettings,
): (request: Request) => Promise<Response> {
  const views = createViews(operations, settings);
  const flash = createFlash();
  const pairingAnswers = createPairingAnswers();
  // Without strict matching, a path answers with or without its last slash: the overview is
  // both `/_obrador` and `/_obrador/`.
  const app = new Hono<PanelEnv>({ strict: false });
  const panel = new Hono<PanelEnv>();

  // An action answers with a redirect to a page, so the address bar shows that page and a reload
  // does not send the form again. The page shows the notice.
  function backTo(path: string) {
    return async (c: PanelContext, notice: Notice): Promise<Response> => {
      await flash.keep(c, notice);
      return c.redirect(path, 303);
    };
  }

  const toOverview = backTo(OVERVIEW);
  const toApprovals = backTo(APPROVALS);
  const toVariables = backTo(VARIABLES);
  const toBackups = backTo(BACKUPS);

  function schemeOf(request: Request): Scheme {
    const forwarded = request.headers.get("x-forwarded-proto");
    if (forwarded === "https" || forwarded === "http") return forwarded;
    return settings.tlsMode === "acme" ? "https" : "http";
  }

  function onAgentHost(request: Request): boolean {
    return sameHost(request.headers.get("host") ?? "", settings.agentHost);
  }

  // What the app host shows when Traefik does not send its requests to a release.
  function websiteReplacement() {
    if (operations.websiteState() === "offline") return websiteOfflinePage();
    return maintenancePage(settings.agentHost);
  }

  app.onError((error, c) => {
    if (error instanceof HTTPException) {
      // The cross-site check is the only one that answers 403 this way.
      if (error.status === 403) {
        log.warn("Rejected {method} {path} from origin {origin}", {
          method: c.req.method,
          path: c.req.path,
          origin: c.req.header("origin") ?? null,
        });
        return views.message(
          c,
          403,
          "Request refused",
          "This action must be sent from the panel itself.",
        );
      }
      return error.getResponse();
    }

    log.error("{route} failed: {message}", {
      route: `${c.req.method} ${c.req.path}`,
      message: errorMessage(error),
    });
    return c.text("Internal error.\n", 500);
  });

  // What is not under the panel. While the agent is stopped, Traefik sends the rest of the
  // agent host here. While the website is offline or has no release, it sends the app host here,
  // and its failover sends those requests with their original path.
  app.notFound((c) => {
    const document = onAgentHost(c.req.raw) ? agentStoppedPage() : websiteReplacement();
    c.status(503);
    return c.render(document);
  });

  app.use(protectiveHeaders);
  app.use(async (c, next) => {
    await next();
    c.header("cache-control", "no-store");
  });
  app.use(documents);

  app.all(`${PREFIX}/healthz`, (c) => c.text("ok\n"));

  // The panel port is on loopback, so every request under the panel must prove that it came
  // through Traefik, and only the agent host, which sits behind the admin check, reaches a page.
  panel.use(async (c, next) => {
    const request = c.req.raw;
    if (!cameThroughProxy(request, settings.proxyToken)) {
      log.warn("Refused {method} {path}: it did not come through the proxy", {
        method: request.method,
        path: c.req.path,
      });
      return c.text("Forbidden.\n", 403);
    }
    if (!onAgentHost(request)) {
      c.status(503);
      return c.render(websiteReplacement());
    }

    // Read only now: after the token check this header comes from Traefik, not from a caller.
    const scheme = schemeOf(request);
    c.set("scheme", scheme);
    c.set("places", installationPlaces(settings, scheme));
    await next();
  });

  // A state-changing request must come from a page of the agent host. The session cookie alone
  // would also be sent with a form posted from another site. The browser reaches Traefik, not
  // this server, so the origin is compared with the agent host and not with the request's URL.
  panel.use(
    csrf({
      origin: (origin) =>
        URL.canParse(origin) && sameHost(new URL(origin).host, settings.agentHost),
    }),
  );

  panel.post("*", async (c, next) => {
    const path = c.req.path.slice(PREFIX.length);
    const actor = actorOf(c);
    log.info("{actor} posted {path}", { actor, path });
    c.set("actor", actor);
    await next();
  });

  // Before the notice is read: the panel's script asks for this again and again, and a notice
  // belongs to the page that the admin sees next.
  panel.get("/live", (c) => views.live(c));
  panel.get("/live/overview", (c) => views.liveOverview(c));
  panel.get(
    "/live/logs",
    validator("query", (value) => logsQuery.parse(value)),
    (c) => {
      const { kind, release } = c.req.valid("query");
      return views.liveLogs(c, kind, release);
    },
  );

  // Every link to the agent, in the panel and in the website, leads here. It is a GET because it
  // is a link, and all it changes is that the admin's own browser gets access to the agent. The
  // one-time link goes only into the redirect, which no page of another origin can read.
  panel.get("/agent", async (c) => {
    const baseUrl = pairingBaseUrl(settings.agentHost, c.var.scheme);
    const opening = await operations.openAgent(baseUrl, c.req.header("cookie"));

    if (opening.kind === "unavailable") {
      return toOverview(c, { kind: "error", message: opening.message });
    }
    return c.redirect(opening.url, 303);
  });

  // Also before the notice is read: the browser saves the file and stays on its page, so a notice
  // would be lost.
  panel.get("/code", async (c) => {
    const download = await operations.downloadCode(actorOf(c));
    if (download.kind === "unavailable") {
      return toOverview(c, { kind: "error", message: download.message });
    }
    return c.body(download.content, 200, {
      "content-type": "application/zip",
      "content-disposition": `attachment; filename="${download.fileName}"`,
    });
  });

  panel.get("*", async (c, next) => {
    c.set("notice", await flash.take(c));
    await next();
  });

  panel.get("/", (c) => views.overview(c, pairingAnswers.take(c)));
  panel.get("/approvals", (c) => views.approvals(c));
  panel.get("/env", (c) => views.variables(c));
  panel.get("/backups", (c) => views.backups(c));
  panel.get("/preview-accounts", (c) => views.testAccounts(c));
  // Pairing is part of the overview. A browser that opens this address is sent there.
  panel.get("/pair", (c) => c.redirect(OVERVIEW, 303));

  panel.get(
    "/logs",
    validator("query", (value) => logsQuery.parse(value)),
    (c) => {
      const { kind, release } = c.req.valid("query");
      return views.logs(c, kind, release);
    },
  );

  panel.post("/rollback", form(releaseForm, toOverview), async (c) => {
    const { release } = c.req.valid("form");
    const result = await operations.rollback(release, c.var.actor);
    return toOverview(c, noticeOf(result));
  });

  panel.post("/approvals/approve", form(releaseForm, toApprovals), async (c) => {
    const { release } = c.req.valid("form");
    const started = await operations.approve(release, c.var.actor);
    if (!started.ok) return toApprovals(c, { kind: "error", message: started.message });
    // The deploy keeps running in the background; the log page follows it.
    started.finished.catch((error) =>
      log.error("Approved deploy failed: {message}", { message: errorMessage(error) }),
    );
    return c.redirect(`${PREFIX}/logs?kind=deploy&release=${release}`, 303);
  });

  panel.post("/approvals/reject", form(releaseForm, toApprovals), async (c) => {
    const { release } = c.req.valid("form");
    const result = await operations.reject(release, c.var.actor);
    return toApprovals(c, noticeOf(result));
  });

  panel.post("/env/set", form(setVariableForm, toVariables), async (c) => {
    const { env, name, value } = c.req.valid("form");
    const result = await operations.setVariable(env, name, value, c.var.actor);
    return toVariables(c, noticeOf(result));
  });

  panel.post("/env/delete", form(deleteVariableForm, toVariables), async (c) => {
    const { env, name } = c.req.valid("form");
    const result = await operations.deleteVariable(env, name, c.var.actor);
    return toVariables(c, noticeOf(result));
  });

  panel.post("/release/restart", async (c) => {
    const result = await operations.restartRelease(c.var.actor);
    return toVariables(c, noticeOf(result));
  });

  panel.post("/cancel", async (c) => {
    const result = await operations.cancelRunning(c.var.actor);
    return toOverview(c, noticeOf(result));
  });

  panel.post("/preview/stop", async (c) => {
    const result = await operations.stopPreview(c.var.actor);
    return toOverview(c, noticeOf(result));
  });

  panel.post("/preview/start", async (c) => {
    const result = await operations.startPreview(c.var.actor);
    return toOverview(c, noticeOf(result));
  });

  panel.post("/agent/stop", async (c) => {
    const result = await operations.stopAgent(c.var.actor);
    return toOverview(c, noticeOf(result));
  });

  panel.post("/agent/start", async (c) => {
    const result = await operations.startAgent(c.var.actor);
    return toOverview(c, noticeOf(result));
  });

  panel.post("/website/offline", async (c) => {
    const result = await operations.takeWebsiteOffline(c.var.actor);
    return toOverview(c, noticeOf(result));
  });

  panel.post("/website/online", async (c) => {
    const result = await operations.putWebsiteOnline(c.var.actor);
    return toOverview(c, noticeOf(result));
  });

  panel.post("/backups/restore", form(restoreForm, toBackups), async (c) => {
    const { name } = c.req.valid("form");
    const result = await operations.restoreBackup(name, c.var.actor);
    return toBackups(c, noticeOf(result));
  });

  panel.post("/deploy-mode", form(deployModeForm, toOverview), async (c) => {
    const { mode } = c.req.valid("form");
    const result = await operations.setDeployMode(mode, c.var.actor);
    return toOverview(c, noticeOf(result));
  });

  panel.post("/start/hide", async (c) => {
    const result = await operations.setOnboardingVisibility("hidden", c.var.actor);
    return toOverview(c, noticeOf(result));
  });

  panel.post("/start/show", async (c) => {
    const result = await operations.setOnboardingVisibility("shown", c.var.actor);
    return toOverview(c, noticeOf(result));
  });

  panel.post("/start/credential", async (c) => {
    const result = await operations.confirmModelCredential(c.var.actor);
    return toOverview(c, noticeOf(result));
  });

  panel.post("/pair", async (c) => {
    const baseUrl = pairingBaseUrl(settings.agentHost, c.var.scheme);
    const result = await operations.pairingLink(baseUrl);
    log.info("Pairing link requested by {actor}", { actor: c.var.actor });
    pairingAnswers.keep(c, result);
    return c.redirect(OVERVIEW, 303);
  });

  panel.on(["GET", "POST"], "*", (c) =>
    views.message(c, 404, "Not found", "This page does not exist."),
  );
  panel.all("*", (c) => c.text("Method not allowed.\n", 405));

  app.route(PREFIX, panel);

  return async (request) => app.fetch(request);
}
