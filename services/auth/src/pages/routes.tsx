import { type Context, Hono } from "hono";
import type { Provider, SessionLookup } from "@/accounts/better-auth.ts";
import { ADMIN_ROLE, hasRole } from "@/accounts/roles.ts";
import { hostnameOf } from "@/origin/hosts.ts";
import type { OriginEnv } from "@/origin/middleware.ts";
import { sanitizeRedirect } from "@/origin/redirect.ts";
import type { SettingsStore } from "@/settings.ts";
import { afterPasswordChange, ChangePasswordPage } from "./change-password.tsx";
import { ForgotPasswordPage } from "./forgot-password.tsx";
import { type PageEnv, pageMiddleware } from "./layout.tsx";
import { LoginPage } from "./login.tsx";
import { ResetPasswordPage } from "./reset-password.tsx";
import { SignupPage } from "./signup.tsx";

type PageRoutesEnv = PageEnv & OriginEnv;

export type PageRoutesDeps = {
  agentHost: string;
  getSessionUser: SessionLookup;
  settings: SettingsStore;
  recoveryEnabled: boolean;
  providers: readonly Provider[];
};

/** Where a page goes when it is done: its `redirect` parameter, sanitized. */
function redirectOf(c: Context<PageRoutesEnv>): string {
  return sanitizeRedirect(c.req.query("redirect"));
}

/**
 * The sign-in pages. Each one is a form that the inline script sends to Better
 * Auth. Each route takes `pageMiddleware` itself: a middleware of this group
 * would also run for every other route under the path it is mounted on.
 */
export function createPageRoutes(deps: PageRoutesDeps): Hono<PageRoutesEnv> {
  const app = new Hono<PageRoutesEnv>();

  app.get("/login", pageMiddleware, async (c) => {
    const { signupEnabled } = await deps.settings.get();
    return c.render(
      <LoginPage
        redirect={redirectOf(c)}
        signupEnabled={signupEnabled}
        recoveryEnabled={deps.recoveryEnabled}
        providers={deps.providers}
      />,
    );
  });

  app.get("/signup", pageMiddleware, async (c) => {
    const { signupEnabled } = await deps.settings.get();
    return c.render(
      <SignupPage
        redirect={redirectOf(c)}
        signupEnabled={signupEnabled}
        providers={deps.providers}
      />,
    );
  });

  app.get("/forgot-password", pageMiddleware, (c) =>
    c.render(
      <ForgotPasswordPage redirect={redirectOf(c)} recoveryEnabled={deps.recoveryEnabled} />,
    ),
  );

  app.get("/reset-password", pageMiddleware, (c) => {
    const linkValid = c.req.query("token") !== undefined && c.req.query("error") === undefined;
    return c.render(<ResetPasswordPage redirect={redirectOf(c)} linkValid={linkValid} />);
  });

  app.get("/change-password", pageMiddleware, async (c) => {
    const redirect = redirectOf(c);
    const { origin } = c.var;
    const user =
      origin === null ? null : await deps.getSessionUser(c.req.raw.headers, origin.proto);

    if (origin !== null && user === null) {
      const back = `/_auth/change-password?redirect=${encodeURIComponent(redirect)}`;
      return c.redirect(`${origin.origin}/_auth/login?redirect=${encodeURIComponent(back)}`, 302);
    }

    const required = user?.mustChangePassword === true;
    const target = afterPasswordChange({
      redirect,
      initialChange: required,
      isAdmin: hasRole(user?.role, ADMIN_ROLE),
      onAgentHost: origin !== null && hostnameOf(origin.host) === deps.agentHost,
    });
    return c.render(<ChangePasswordPage redirect={target} required={required} />);
  });

  return app;
}
