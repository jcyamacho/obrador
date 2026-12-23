import { createFileRoute, Link } from "@tanstack/react-router";
import { MailCheck, MailX, TriangleAlert } from "lucide-react";
import { type SubmitEvent, useState } from "react";
import { AuthCard } from "@/components/auth-card";
import { AuthState } from "@/components/auth-state";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button, buttonVariants } from "@/components/ui/button";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { authClient } from "@/lib/auth-client";
import { problemOf } from "@/lib/form-request";
import { pageTitle } from "@/lib/site";
import { getAuthSettings } from "@/server/auth-settings";

export const Route = createFileRoute("/forgot-password")({
  loader: () => getAuthSettings(),
  head: () => ({ meta: [{ title: pageTitle("Forgot password") }] }),
  component: ForgotPasswordPage,
});

function ForgotPasswordPage() {
  const { recoveryEnabled } = Route.useLoaderData();

  if (!recoveryEnabled) {
    return (
      <AuthState
        icon={MailX}
        title="Password recovery is off"
        actions={
          <Link to="/login" className={buttonVariants({ variant: "outline" })}>
            Back to sign in
          </Link>
        }
      >
        This site cannot send a reset link. Ask an administrator to set a new password for you.
      </AuthState>
    );
  }

  return <RecoveryForm />;
}

function RecoveryForm() {
  const [requested, setRequested] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function handleSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const email = String(new FormData(event.currentTarget).get("email"));

    setPending(true);
    setError(null);
    const problem = await problemOf(async () => {
      const result = await authClient.requestPasswordReset({
        email,
        redirectTo: "/reset-password",
      });

      // The auth server answers the same way for a known and an unknown address. An error here
      // means the request itself failed, so it says nothing about the address either.
      return result.error ? "The request could not be sent. Try again." : null;
    });
    setPending(false);
    setError(problem);
    setRequested(problem === null);
  }

  if (requested) {
    return (
      <AuthCard title="Check your email" description="The request was received.">
        <div className="flex flex-col gap-4">
          <Alert>
            <MailCheck />
            <AlertDescription>
              If the address has an account, a link to choose a new password is on its way. The link
              works for a limited time.
            </AlertDescription>
          </Alert>
          <BackToSignIn />
        </div>
      </AuthCard>
    );
  }

  return (
    <AuthCard title="Forgot password" description="We send a link to choose a new one.">
      <form onSubmit={handleSubmit} className="flex flex-col gap-4">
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
        <Button type="submit" disabled={pending}>
          {pending ? "Sending…" : "Send reset link"}
        </Button>
        <BackToSignIn />
      </form>
    </AuthCard>
  );
}

function BackToSignIn() {
  return (
    <Link to="/login" className="text-sm text-muted-foreground underline-offset-4 hover:underline">
      Back to sign in
    </Link>
  );
}
