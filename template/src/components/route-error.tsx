import { type ErrorComponentProps, Link, useRouter } from "@tanstack/react-router";
import { TriangleAlert } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button, buttonVariants } from "@/components/ui/button";
import { texts } from "@/i18n/texts";

export function RouteError({ error, reset }: ErrorComponentProps) {
  const t = texts().routeError;
  const { common } = texts();
  const router = useRouter();
  // Error messages can contain internals such as a failed query, so only development shows them.
  const message = error instanceof Error ? error.message : String(error);
  const detail = import.meta.env.DEV ? message : t.body;

  function retry() {
    reset();
    router.invalidate();
  }

  return (
    <main className="mx-auto flex min-h-svh max-w-md flex-col justify-center gap-4 p-6">
      <Alert variant="destructive">
        <TriangleAlert />
        <AlertTitle>{t.title}</AlertTitle>
        <AlertDescription>{detail}</AlertDescription>
      </Alert>
      <div className="flex flex-wrap gap-2">
        <Button variant="outline" onClick={retry}>
          {common.tryAgain}
        </Button>
        <Link to="/" className={buttonVariants({ variant: "ghost" })}>
          {common.backToHome}
        </Link>
      </div>
    </main>
  );
}
