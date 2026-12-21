import { createFileRoute, Link } from "@tanstack/react-router";
import { MailCheck, MailX, TriangleAlert } from "lucide-react";
import { type SubmitEvent, useState } from "react";
import { AuthCard } from "@/components/auth-card";
import { AuthState } from "@/components/auth-state";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { authClient } from "@/lib/auth-client";
import { getAuthSettings } from "@/server/auth-settings";

export const Route = createFileRoute("/forgot-password")({
  loader: () => getAuthSettings(),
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
  const [failed, setFailed] = useState(false);
  const [pending, setPending] = useState(false);

  async function handleSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const email = String(new FormData(event.currentTarget).get("email"));

    setPending(true);
    setFailed(false);
    const result = await authClient.requestPasswordReset({ email, redirectTo: "/reset-password" });
    setPending(false);

    // The auth server answers the same way for a known and an unknown address. An error here
    // means the request itself failed, so it says nothing about the address either.
    if (result.error) {
      setFailed(true);
      return;
    }

    setRequested(true);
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
        {failed && (
          <Alert variant="destructive">
            <TriangleAlert />
            <AlertDescription>The request could not be sent. Try again.</AlertDescription>
          </Alert>
        )}
        <div className="flex flex-col gap-2">
          <Label htmlFor="email">Email</Label>
          <Input id="email" name="email" type="email" autoComplete="email" required />
        </div>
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
