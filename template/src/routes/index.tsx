import { createFileRoute, Link } from "@tanstack/react-router";
import { buttonVariants } from "@/components/ui/button";

export const Route = createFileRoute("/")({ component: Home });

function Home() {
  return (
    <main className="mx-auto flex min-h-svh max-w-2xl flex-col justify-center gap-6 px-6 py-16">
      <p className="text-sm font-medium text-muted-foreground">Obrador</p>
      <h1 className="text-4xl font-semibold tracking-tight text-balance">Your app is live.</h1>
      <p className="text-lg text-pretty text-muted-foreground">
        This is the starting point. Sign in to try the example notes, or ask the agent to turn it
        into the app you need.
      </p>
      <div className="flex flex-wrap gap-3">
        <Link to="/app" className={buttonVariants({ size: "lg" })}>
          Open the app
        </Link>
        <Link to="/signup" className={buttonVariants({ variant: "outline", size: "lg" })}>
          Create an account
        </Link>
      </div>
    </main>
  );
}
