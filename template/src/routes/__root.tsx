import { createRootRoute, HeadContent, Link, Outlet, Scripts } from "@tanstack/react-router";
import type { ReactNode } from "react";
import { AdminDock } from "@/components/admin-dock";
import { BuildVersionGuard } from "@/components/build-version-guard";
import { buttonVariants } from "@/components/ui/button";
import { site } from "@/lib/site";
import { getAdminLinks } from "@/server/admin";
import appCss from "../styles/app.css?url";

export const Route = createRootRoute({
  loader: async () => ({ adminLinks: await getAdminLinks() }),
  // Signing in and out loads a new document, so one lookup per document is enough.
  staleTime: Number.POSITIVE_INFINITY,
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1" },
      { title: site.name },
    ],
    links: [
      { rel: "stylesheet", href: appCss },
      { rel: "icon", href: "/favicon.ico" },
    ],
  }),
  component: Root,
  notFoundComponent: NotFound,
  shellComponent: RootDocument,
});

function Root() {
  const { adminLinks } = Route.useLoaderData();

  return (
    <>
      <Outlet />
      <AdminDock links={adminLinks} />
    </>
  );
}

function RootDocument({ children }: { children: ReactNode }) {
  return (
    <html lang={site.language} data-motion={site.motion ? "on" : "off"}>
      <head>
        <HeadContent />
      </head>
      <body>
        {children}
        <BuildVersionGuard />
        <Scripts />
      </body>
    </html>
  );
}

function NotFound() {
  return (
    <main className="mx-auto flex min-h-svh max-w-md flex-col items-start justify-center gap-4 p-6">
      <p className="font-mono text-sm text-muted-foreground">404</p>
      <h1 className="text-2xl font-semibold">Page not found</h1>
      <p className="text-muted-foreground">There is nothing at this address.</p>
      <Link to="/" className={buttonVariants({ variant: "outline" })}>
        Back to the home page
      </Link>
    </main>
  );
}
