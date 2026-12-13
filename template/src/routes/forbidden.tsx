import { createFileRoute, Link } from "@tanstack/react-router";
import { ShieldX } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";

export const Route = createFileRoute("/forbidden")({ component: ForbiddenPage });

function ForbiddenPage() {
  return (
    <main className="mx-auto flex min-h-svh max-w-sm flex-col justify-center px-6 py-16">
      <section className="flex flex-col items-center gap-4 rounded-xl border border-destructive/30 bg-destructive/5 p-8 text-center">
        <div className="flex size-12 items-center justify-center rounded-full bg-destructive/10 text-destructive">
          <ShieldX className="size-5" />
        </div>
        <h1 className="text-lg font-semibold">You do not have access</h1>
        <p className="text-sm text-muted-foreground">
          That page is for administrators. Ask an administrator to change your role if you need it.
        </p>
        <Link to="/account" className={buttonVariants({ variant: "outline" })}>
          Back to your account
        </Link>
      </section>
    </main>
  );
}
