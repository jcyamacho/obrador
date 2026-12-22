import { createFileRoute, Outlet } from "@tanstack/react-router";
import { AppShell } from "@/components/app-shell";
import { requireSession } from "@/server/auth";

// Every route under `_authed/` needs a session. The check runs before any child loader.
export const Route = createFileRoute("/_authed")({
  beforeLoad: async ({ location }) => {
    const session = await requireSession(location.href);
    return { session };
  },
  component: AuthedLayout,
});

function AuthedLayout() {
  const { session } = Route.useRouteContext();

  return (
    <AppShell session={session}>
      <Outlet />
    </AppShell>
  );
}
