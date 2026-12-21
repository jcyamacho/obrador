import { type ErrorComponentProps, Link, useRouter } from "@tanstack/react-router";
import { TriangleAlert } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button, buttonVariants } from "@/components/ui/button";

export function RouteError({ error, reset }: ErrorComponentProps) {
  const router = useRouter();
  // Error messages can contain internals such as a failed query, so only development shows them.
  const message = error instanceof Error ? error.message : String(error);
  const detail = import.meta.env.DEV ? message : "The page could not be loaded.";

  function retry() {
    reset();
    router.invalidate();
  }

  return (
    <main className="mx-auto flex min-h-svh max-w-md flex-col justify-center gap-4 p-6">
      <Alert variant="destructive">
        <TriangleAlert />
        <AlertTitle>Something went wrong</AlertTitle>
        <AlertDescription>{detail}</AlertDescription>
      </Alert>
      <div className="flex flex-wrap gap-2">
        <Button variant="outline" onClick={retry}>
          Try again
        </Button>
        <Link to="/" className={buttonVariants({ variant: "ghost" })}>
          Back to the home page
        </Link>
      </div>
    </main>
  );
}
