import { createFileRoute, getRouteApi, Link } from "@tanstack/react-router";
import { ArrowRight, Sparkles } from "lucide-react";
import { SiteHeader } from "@/components/site-header";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { getSession } from "@/server/auth";

export const Route = createFileRoute("/")({
  loader: async () => {
    const session = await getSession();
    return { session };
  },
  component: Home,
});

const rootRoute = getRouteApi("__root__");

const STEPS = [
  {
    title: "Ask the agent",
    body: "Describe the change in your own words, in the agent's chat.",
  },
  {
    title: "Look at it",
    body: "The preview shows the change as it is being made.",
  },
  {
    title: "Say “publish”",
    body: "Nothing reaches your website until you ask for it.",
  },
];

function Home() {
  const { session } = Route.useLoaderData();
  const { adminLinks } = rootRoute.useLoaderData();

  return (
    <div className="min-h-svh">
      <SiteHeader session={session} />

      <main className="mx-auto flex max-w-page flex-col gap-12 px-4 py-12 sm:px-6 sm:py-16">
        <section className="flex flex-col gap-4">
          <h1 className="text-4xl font-semibold tracking-tight text-balance">
            Your website is up.
          </h1>
          <p className="max-w-xl text-lg text-pretty text-muted-foreground">
            This page is the starting point. Tell the agent what your website is for, and it turns
            this into it.
          </p>
          {adminLinks ? (
            <div className="flex flex-wrap items-center gap-3">
              <a
                href={adminLinks.agent}
                target="_blank"
                rel="noopener"
                className={buttonVariants({ size: "lg" })}
              >
                <Sparkles />
                Edit with the agent
              </a>
            </div>
          ) : (
            !session && (
              <div className="flex flex-wrap items-center gap-3">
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
        </section>

        <section className="flex flex-col gap-4">
          <h2 className="text-lg font-semibold">How a change gets made</h2>
          <ol className="grid gap-4 sm:grid-cols-3">
            {STEPS.map((step, index) => (
              <li key={step.title}>
                <Card className="h-full">
                  <CardHeader>
                    <CardDescription>Step {index + 1}</CardDescription>
                    <CardTitle>{step.title}</CardTitle>
                  </CardHeader>
                  <CardContent className="text-sm text-muted-foreground">{step.body}</CardContent>
                </Card>
              </li>
            ))}
          </ol>
        </section>
      </main>
    </div>
  );
}
