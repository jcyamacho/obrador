import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowRight } from "lucide-react";
import { BrandMark } from "@/components/brand-mark";
import { buttonVariants } from "@/components/ui/button";
import { getSession } from "@/lib/auth";
import { hasRole } from "@/lib/session";
import { getInstallationLinks } from "@/server/admin";

export const Route = createFileRoute("/")({
  loader: async () => {
    const session = await getSession();
    const isAdmin = session !== null && hasRole(session.user, "admin");
    const links = isAdmin ? await getInstallationLinks() : null;
    return { session, links };
  },
  component: Home,
});

const STEPS = [
  { title: "Ask the agent", body: "Describe the change in your own words, in the agent's chat." },
  { title: "Look at it", body: "The preview shows the change as it is being made." },
  { title: "Say “publish”", body: "Nothing reaches your website until you ask for it." },
];

function Home() {
  const { session, links } = Route.useLoaderData();
  const user = session?.user;

  return (
    <div className="min-h-svh">
      <header className="border-b bg-card">
        <div className="mx-auto flex h-14 max-w-5xl items-center gap-6 px-4 sm:px-6">
          <span className="flex items-center gap-2.5 font-bold tracking-tight">
            <BrandMark className="size-5.5" />
            Obrador
          </span>
          <nav className="ml-auto flex items-center gap-2 text-sm">
            {user ? (
              <Link to="/account" className={buttonVariants({ variant: "ghost", size: "sm" })}>
                {user.name}
              </Link>
            ) : (
              <>
                <Link to="/login" className={buttonVariants({ variant: "ghost", size: "sm" })}>
                  Sign in
                </Link>
                <Link to="/signup" className={buttonVariants({ variant: "outline", size: "sm" })}>
                  Create an account
                </Link>
              </>
            )}
          </nav>
        </div>
      </header>

      <main className="mx-auto flex max-w-5xl flex-col gap-14 px-4 py-14 sm:px-6 sm:py-20">
        <section className="crop-marks p-3.5">
          <div className="flex flex-col gap-8 bg-card px-6 py-10 shadow-sm sm:flex-row sm:items-center sm:px-10 sm:py-14">
            <span className="inline-flex w-fit -rotate-4 items-center rounded-sm border-2 border-ok px-4 py-1.5 text-lg font-extrabold tracking-[0.16em] text-ok uppercase outline outline-1 outline-offset-2 outline-ok">
              Live
            </span>
            <div className="flex flex-col gap-3">
              <h1 className="text-4xl font-semibold tracking-tight text-balance sm:text-5xl">
                Your website is up.
              </h1>
              <p className="max-w-xl text-lg text-pretty text-muted-foreground">
                This page is the starting point. Tell the agent what your website is for, and it
                turns this into it.
              </p>
              {links ? (
                <div className="mt-3 flex flex-wrap items-center gap-3">
                  <a href={links.agentUrl} className={buttonVariants({ size: "lg" })}>
                    Open the agent
                    <ArrowRight />
                  </a>
                  {links.previewUrl && (
                    <a
                      href={links.previewUrl}
                      className={buttonVariants({ variant: "outline", size: "lg" })}
                    >
                      Open the preview
                    </a>
                  )}
                  <a
                    href={links.panelUrl}
                    className={buttonVariants({ variant: "outline", size: "lg" })}
                  >
                    Open the panel
                  </a>
                </div>
              ) : (
                !user && (
                  <div className="mt-3 flex flex-wrap items-center gap-3">
                    <Link to="/login" className={buttonVariants({ size: "lg" })}>
                      Sign in to start
                      <ArrowRight />
                    </Link>
                    <p className="text-sm text-muted-foreground">
                      The owner of this website signs in to reach the agent.
                    </p>
                  </div>
                )
              )}
            </div>
          </div>
        </section>

        <section className="flex flex-col gap-6">
          <h2 className="text-lg font-semibold">How a change gets made</h2>
          <ol className="grid gap-3 sm:grid-cols-3">
            {STEPS.map((step, index) => (
              <li key={step.title} className="flex gap-4 rounded-lg border bg-card p-5">
                <span
                  aria-hidden="true"
                  className="flex size-7 shrink-0 items-center justify-center rounded-full border border-waiting text-sm font-bold text-waiting"
                >
                  {index + 1}
                </span>
                <div className="flex flex-col gap-1">
                  <h3 className="font-semibold">{step.title}</h3>
                  <p className="text-sm text-muted-foreground">{step.body}</p>
                </div>
              </li>
            ))}
          </ol>
        </section>
      </main>
    </div>
  );
}
