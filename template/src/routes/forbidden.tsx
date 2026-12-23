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
import { texts } from "@/i18n/texts";
import { pageTitle } from "@/lib/site";

export const Route = createFileRoute("/forbidden")({
  head: () => ({ meta: [{ title: pageTitle(texts().forbidden.title) }] }),
  component: ForbiddenPage,
});

function ForbiddenPage() {
  const t = texts().forbidden;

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
            <h1>{t.title}</h1>
          </EmptyTitle>
          <EmptyDescription>{t.body}</EmptyDescription>
        </EmptyHeader>
        <EmptyContent>
          <Link to="/account" className={buttonVariants({ variant: "outline" })}>
            {texts().common.backToAccount}
          </Link>
        </EmptyContent>
      </Empty>
    </main>
  );
}
