import { createFileRoute, Link } from "@tanstack/react-router";
import { ShieldX } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
import { pageTitle } from "@/lib/site";

export const Route = createFileRoute("/forbidden")({
  head: () => ({ meta: [{ title: pageTitle("You do not have access") }] }),
  component: ForbiddenPage,
});

function ForbiddenPage() {
  return (
    <main className="mx-auto flex min-h-svh max-w-sm flex-col justify-center px-6 py-16">
      <Empty className="flex-none border border-solid border-destructive/30 bg-destructive/5 p-8">
        <EmptyHeader>
          <EmptyMedia
            variant="icon"
            className="size-12 rounded-full bg-destructive/10 text-destructive"
          >
            <ShieldX className="size-5" />
          </EmptyMedia>
          <EmptyTitle className="text-lg font-semibold">
            <h1>You do not have access</h1>
          </EmptyTitle>
          <EmptyDescription>
            That page is for administrators. Ask an administrator to change your role if you need
            it.
          </EmptyDescription>
        </EmptyHeader>
        <EmptyContent>
          <Link to="/account" className={buttonVariants({ variant: "outline" })}>
            Back to your account
          </Link>
        </EmptyContent>
      </Empty>
    </main>
  );
}
