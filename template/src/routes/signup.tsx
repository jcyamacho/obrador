import { createFileRoute, Link } from "@tanstack/react-router";
import { Lock, MailCheck, TriangleAlert } from "lucide-react";
import { type SubmitEvent, useState } from "react";
import { z } from "zod";
import { AuthCard } from "@/components/auth-card";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { authClient } from "@/lib/auth-client";
import { destinationAfterSignIn } from "@/lib/auth";
import { getAuthSettings } from "@/server/auth-settings";

const searchSchema = z.object({ redirect: z.string().optional() });

export const Route = createFileRoute("/signup")({
  validateSearch: searchSchema,
  loader: () => getAuthSettings(),
  component: SignupPage,
});

function SignupPage() {
  const { signupEnabled } = Route.useLoaderData();
  const search = Route.useSearch();

  if (!signupEnabled) {
    return <SignupClosed />;
  }

  return <SignupForm requested={search.redirect} />;
}

function SignupClosed() {
  return (
    <main className="mx-auto flex min-h-svh max-w-sm flex-col justify-center px-6 py-16">
      <section className="flex flex-col items-center gap-4 rounded-xl border border-dashed bg-muted/40 p-8 text-center">
        <div className="flex size-12 items-center justify-center rounded-full bg-muted text-muted-foreground">
          <Lock className="size-5" />
        </div>
        <h1 className="text-lg font-semibold">Sign-up is closed</h1>
        <p className="text-sm text-muted-foreground">
          New accounts are not being accepted right now. If you already have one, sign in.
        </p>
        <Link to="/login" className={buttonVariants({ variant: "outline" })}>
          Sign in
        </Link>
      </section>
    </main>
  );
}

function SignupForm({ requested }: { requested: string | undefined }) {
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [awaitingVerification, setAwaitingVerification] = useState(false);

  async function handleSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const name = String(form.get("name"));
    const email = String(form.get("email"));
    const password = String(form.get("password"));

    setPending(true);
    setError(null);
    const result = await authClient.signUp.email({ name, email, password });

    if (result.error) {
      setError(result.error.message ?? "Sign-up failed. Try again.");
      setPending(false);
      return;
    }

    // Without a token the account exists but has no session yet: the auth server waits for the
    // email address to be verified.
    if (!result.data.token) {
      setAwaitingVerification(true);
      return;
    }

    const destination = await destinationAfterSignIn(requested);
    window.location.assign(destination);
  }

  if (awaitingVerification) {
    return (
      <AuthCard title="Check your email" description="Your account was created.">
        <Alert>
          <MailCheck />
          <AlertDescription>
            Open the link we sent you to verify your address, then{" "}
            <Link to="/login" search={{ redirect: requested }}>
              sign in
            </Link>
            .
          </AlertDescription>
        </Alert>
      </AuthCard>
    );
  }

  return (
    <AuthCard title="Create an account" description="It takes a name, an email and a password.">
      <form onSubmit={handleSubmit} className="flex flex-col gap-4">
        {error && (
          <Alert variant="destructive">
            <TriangleAlert />
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}
        <div className="flex flex-col gap-2">
          <Label htmlFor="name">Name</Label>
          <Input id="name" name="name" autoComplete="name" required />
        </div>
        <div className="flex flex-col gap-2">
          <Label htmlFor="email">Email</Label>
          <Input id="email" name="email" type="email" autoComplete="email" required />
        </div>
        <div className="flex flex-col gap-2">
          <Label htmlFor="password">Password</Label>
          <Input
            id="password"
            name="password"
            type="password"
            autoComplete="new-password"
            minLength={8}
            required
          />
        </div>
        <Button type="submit" disabled={pending}>
          {pending ? "Creating account…" : "Create account"}
        </Button>
        <p className="text-sm text-muted-foreground">
          Already have an account?{" "}
          <Link
            to="/login"
            search={{ redirect: requested }}
            className="underline-offset-4 hover:underline"
          >
            Sign in
          </Link>
        </p>
      </form>
    </AuthCard>
  );
}
