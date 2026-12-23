import { createFileRoute, getRouteApi, Link } from "@tanstack/react-router";
import { ArrowRight, Sparkles } from "lucide-react";
import { SiteHeader } from "@/components/site-header";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { texts } from "@/i18n/texts";
import { getSession } from "@/server/auth";

export const Route = createFileRoute("/")({
  loader: async () => {
    const session = await getSession();
    return { session };
  },
  head: () => ({ meta: [{ name: "description", content: texts().home.description }] }),
  component: Home,
});

const rootRoute = getRouteApi("__root__");

function Home() {
  const { session } = Route.useLoaderData();
  const { adminLinks } = rootRoute.useLoaderData();
  const t = texts().home;

  return (
    <div className="min-h-svh">
      <SiteHeader session={session} />

      <main className="mx-auto flex max-w-page flex-col gap-12 px-4 py-12 sm:px-6 sm:py-16">
        <section className="flex flex-col gap-4">
          <h1 className="text-4xl font-semibold tracking-tight text-balance">{t.title}</h1>
          <p className="max-w-xl text-lg text-pretty text-muted-foreground">{t.introduction}</p>
          {adminLinks ? (
            <div className="flex flex-wrap items-center gap-3">
              <a
                href={adminLinks.agent}
                target="_blank"
                rel="noopener"
                className={buttonVariants({ size: "lg" })}
              >
                <Sparkles />
                {t.editWithAgent}
              </a>
            </div>
          ) : (
            !session && (
              <div className="flex flex-wrap items-center gap-3">
                <Link to="/login" className={buttonVariants({ size: "lg" })}>
                  {t.signInToStart}
                  <ArrowRight />
                </Link>
                <p className="text-sm text-muted-foreground">{t.ownerSignsIn}</p>
              </div>
            )
          )}
        </section>

        <section className="flex flex-col gap-4">
          <h2 className="text-lg font-semibold">{t.stepsTitle}</h2>
          <ol className="grid gap-4 sm:grid-cols-3">
            {t.steps.map((step, index) => (
              <li key={step.title}>
                <Card className="h-full">
                  <CardHeader>
                    <CardDescription>{t.step(index + 1)}</CardDescription>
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
