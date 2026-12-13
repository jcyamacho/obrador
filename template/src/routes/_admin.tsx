import { createFileRoute, Outlet } from "@tanstack/react-router";
import { AppShell } from "@/components/app-shell";
import { requireRole } from "@/lib/auth";

// Every route under `_admin/` needs the admin role. This check decides what the browser shows;
// each server function that serves admin data must check the role again.
export const Route = createFileRoute("/_admin")({
  beforeLoad: async ({ location }) => {
    const session = await requireRole("admin", location.href);
    return { session };
  },
  component: AdminLayout,
});

function AdminLayout() {
  const { session } = Route.useRouteContext();

  return (
    <AppShell user={session.user} avatarImageId={session.avatarImageId}>
      <Outlet />
    </AppShell>
  );
}
