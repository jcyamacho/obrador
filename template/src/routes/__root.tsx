import { createRootRoute, HeadContent, Link, Outlet, Scripts } from "@tanstack/react-router";
import type { ReactNode } from "react";
import { AdminDock } from "@/components/admin-dock";
import { BuildVersionGuard } from "@/components/build-version-guard";
import { buttonVariants } from "@/components/ui/button";
import { texts } from "@/i18n/texts";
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
    <html lang={site.language} data-motion={site.motion ? "on" : "off"} data-site-name={site.name}>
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
  const t = texts().notFound;

  return (
    <main className="mx-auto flex min-h-svh max-w-md flex-col items-start justify-center gap-4 p-6">
      <p className="font-mono text-sm text-muted-foreground">404</p>
      <h1 className="text-2xl font-semibold">{t.title}</h1>
      <p className="text-muted-foreground">{t.body}</p>
      <Link to="/" className={buttonVariants({ variant: "outline" })}>
        {texts().common.backToHome}
      </Link>
    </main>
  );
}
