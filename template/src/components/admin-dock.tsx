import { useLocation } from "@tanstack/react-router";
import { lazy, Suspense } from "react";
import { isPreview } from "@/lib/build-version";
import type { AdminLinks } from "@/server/admin";

// Loaded on demand, because most visitors are not admins and never need its code.
const AdminDockBar = lazy(async () => {
  const { AdminDockBar } = await import("@/components/admin-dock-bar");
  return { default: AdminDockBar };
});

/**
 * The admin's way to the agent, the preview and the panel from every page. It floats over the page
 * and is not part of the site's design, so a new header or layout does not affect it. An admin can
 * drag it out of the way, and the browser remembers where.
 *
 * Mounted once in the root route. The preview shows it only on an address with `?dock`, because
 * there it would look like a part of the design under review.
 */
export function AdminDock({ links }: { links: AdminLinks | null }) {
  const requested = useLocation({
    select: ({ searchStr }) => new URLSearchParams(searchStr).has("dock"),
  });

  if (links === null || (isPreview && !requested)) {
    return null;
  }

  return (
    <Suspense>
      <AdminDockBar links={links} />
    </Suspense>
  );
}
