import { Hono } from "hono";
import type { AuthGateway, SessionUser } from "@/accounts/better-auth.ts";
import { ADMIN_ROLE, hasRole } from "@/accounts/roles.ts";
import { hostnameOf, siblingOrigin } from "@/origin/hosts.ts";
import type { OriginEnv } from "@/origin/middleware.ts";
import { sanitizeRedirect } from "@/origin/redirect.ts";
import { ForbiddenPage } from "@/pages/forbidden.tsx";
import { type PageEnv, pageMiddleware } from "@/pages/layout.tsx";
import { decideVerify } from "@/verify.tsx";
import { createCodeStore } from "./codes.ts";
import { createPreviewPass } from "./pass.ts";

const OPEN_PATH = "/preview/open";
const ENTER_PATH = "/preview/enter";

export type PreviewRoutesDeps = {
  agentHost: string;
  previewHost: string;
  secret: string;
  getSession: AuthGateway["getSession"];
  findSessionUser: (sessionId: string) => Promise<SessionUser | null>;
};

function mayOpenPreview(user: SessionUser | null): boolean {
  return user !== null && hasRole(user.role, ADMIN_ROLE) && !user.mustChangePassword;
}

/**
 * Who may open the preview host. An admin proves it on the agent host, and the preview host gets
 * a pass that says nothing to the website about who is signed in:
 *
 * 1. `/verify/preview`, which Traefik asks before each request, finds no pass and sends the
 *    browser to the agent host.
 * 2. `/preview/open`, on the agent host, checks for an admin and sends the browser back to the
 *    preview host with a one-time code.
 * 3. `/preview/enter`, on the preview host, trades the code for the pass.
 */
export function createPreviewRoutes(deps: PreviewRoutesDeps): Hono<PageEnv & OriginEnv> {
  const { agentHost, previewHost } = deps;
  const codes = createCodeStore();
  const pass = createPreviewPass(deps.secret);
  const app = new Hono<PageEnv & OriginEnv>();

  app.get("/verify/preview", pageMiddleware, async (c) => {
    const { origin } = c.var;
    if (origin === null || hostnameOf(origin.host) !== previewHost) {
      c.status(403);
      return c.render(<ForbiddenPage reason="unknown-host" />);
    }

    const sessionId = await pass.read(c, origin.proto);
    const user = sessionId === null ? null : await deps.findSessionUser(sessionId);
    if (mayOpenPreview(user)) {
      return c.body(null, 200);
    }

    const redirect = sanitizeRedirect(c.req.header("x-forwarded-uri"));
    const query = new URLSearchParams({ redirect });
    return c.redirect(`${siblingOrigin(origin, agentHost)}/_auth${OPEN_PATH}?${query}`, 302);
  });

  app.get(OPEN_PATH, pageMiddleware, async (c) => {
    const { origin } = c.var;
    if (origin === null || hostnameOf(origin.host) !== agentHost) {
      return c.notFound();
    }

    const redirect = sanitizeRedirect(c.req.query("redirect"));
    const self = `/_auth${OPEN_PATH}?${new URLSearchParams({ redirect })}`;
    const session = await deps.getSession(c.req.raw.headers, origin);
    const decision = decideVerify({
      origin,
      forwardedUri: self,
      requiredRole: ADMIN_ROLE,
      user: session?.user ?? null,
    });

    if (decision.kind === "redirect") {
      return c.redirect(decision.location, 302);
    }
    if (decision.kind === "forbidden" || session === null) {
      c.status(403);
      return c.render(<ForbiddenPage reason="missing-role" redirect={self} />);
    }

    const query = new URLSearchParams({ code: codes.issue(session.id), redirect });
    return c.redirect(`${siblingOrigin(origin, previewHost)}/_auth${ENTER_PATH}?${query}`, 302);
  });

  app.get(ENTER_PATH, async (c) => {
    const { origin } = c.var;
    if (origin === null || hostnameOf(origin.host) !== previewHost) {
      return c.notFound();
    }

    // Without a valid code the browser still goes to the page. If it has no pass either, the
    // check there starts over and gets a new code.
    const sessionId = codes.redeem(c.req.query("code") ?? "");
    if (sessionId !== null) {
      await pass.give(c, origin.proto, sessionId);
    }
    const redirect = sanitizeRedirect(c.req.query("redirect"));
    return c.redirect(`${origin.origin}${redirect}`, 302);
  });

  return app;
}
