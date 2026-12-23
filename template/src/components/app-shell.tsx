import type { ReactNode } from "react";
import { SiteHeader } from "@/components/site-header";
import type { Session } from "@/lib/session";

interface AppShellProps {
  session: Session;
  children: ReactNode;
}

/** The frame of every signed-in page: the site header above the page. */
export function AppShell({ session, children }: AppShellProps) {
  return (
    <div className="min-h-svh">
      <SiteHeader session={session} />
      <main className="mx-auto max-w-page px-4 py-10 sm:px-6">{children}</main>
    </div>
  );
}
