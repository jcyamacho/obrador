import { createFileRoute, Link } from "@tanstack/react-router";
import { CircleCheck, TriangleAlert } from "lucide-react";
import { type SubmitEvent, useState } from "react";
import { z } from "zod";
import { AuthCard } from "@/components/auth-card";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { openPageAfterSignIn } from "@/lib/after-sign-in";
import { authClient } from "@/lib/auth-client";
import { authErrorMessage } from "@/lib/auth-error";
import { problemOf } from "@/lib/form-request";
import { searchParam } from "@/lib/search";
import { pageTitle } from "@/lib/site";
import { redirectSignedIn } from "@/server/auth";
import { getAuthSettings } from "@/server/auth-settings";

const searchSchema = z.object({
  redirect: searchParam(z.string()),
  // Set by the reset-password page after a successful reset.
  passwordReset: searchParam(z.boolean()),
});

export const Route = createFileRoute("/login")({
  validateSearch: searchSchema,
  beforeLoad: ({ search }) => redirectSignedIn(search.redirect),
  loader: () => getAuthSettings(),
  head: () => ({ meta: [{ title: pageTitle("Sign in") }] }),
  component: LoginPage,
});

function LoginPage() {
  const { signupEnabled, recoveryEnabled } = Route.useLoaderData();
  const search = Route.useSearch();
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function handleSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const email = String(form.get("email"));
    const password = String(form.get("password"));

    setPending(true);
    setError(null);
    const problem = await problemOf(async () => {
      const result = await authClient.signIn.email({ email, password });

      if (result.error) {
        return authErrorMessage(result.error, "Sign-in failed. Try again.");
      }

      await openPageAfterSignIn(search.redirect);
      return null;
    });

    if (problem !== null) {
      setError(problem);
      setPending(false);
    }
  }

  return (
    <AuthCard title="Sign in" description="Use the email and password of your account.">
      <form onSubmit={handleSubmit} className="flex flex-col gap-4">
        {search.passwordReset && !error && (
          <Alert variant="success">
            <CircleCheck />
            <AlertDescription>
              Your password was changed. Sign in with the new one.
            </AlertDescription>
          </Alert>
        )}
        {error && (
          <Alert variant="destructive">
            <TriangleAlert />
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}
        <Field>
          <FieldLabel htmlFor="email">Email</FieldLabel>
          <Input id="email" name="email" type="email" autoComplete="email" required />
        </Field>
        <Field>
          <FieldLabel htmlFor="password">Password</FieldLabel>
          <Input
            id="password"
            name="password"
            type="password"
            autoComplete="current-password"
            required
          />
        </Field>
        <Button type="submit" disabled={pending}>
          {pending ? "Signing in…" : "Sign in"}
        </Button>
        <div className="flex justify-between text-sm text-muted-foreground">
          {signupEnabled && (
            <Link
              to="/signup"
              search={{ redirect: search.redirect }}
              className="underline-offset-4 hover:underline"
            >
              Create an account
            </Link>
          )}
          {recoveryEnabled && (
            <Link to="/forgot-password" className="ml-auto underline-offset-4 hover:underline">
              Forgot password?
            </Link>
          )}
        </div>
      </form>
    </AuthCard>
  );
}
