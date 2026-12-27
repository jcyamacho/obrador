import { createFileRoute, Link } from "@tanstack/react-router";
import { MailCheck, MailX, TriangleAlert } from "lucide-react";
import { type SubmitEvent, useState } from "react";
import { AuthCard } from "@/components/auth-card";
import { AuthState } from "@/components/auth-state";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button, buttonVariants } from "@/components/ui/button";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { texts } from "@/i18n/texts";
import { authClient } from "@/lib/auth-client";
import { problemOf } from "@/lib/form-request";
import { pageTitle } from "@/lib/site";
import { getAuthSettings } from "@/server/auth-settings";

export const Route = createFileRoute("/forgot-password")({
  loader: () => getAuthSettings(),
  head: () => ({ meta: [{ title: pageTitle(texts().forgotPassword.title) }] }),
  component: ForgotPasswordPage,
});

function ForgotPasswordPage() {
  const { recoveryEnabled } = Route.useLoaderData();
  const t = texts().forgotPassword;

  if (!recoveryEnabled) {
    return (
      <AuthState
        icon={MailX}
        title={t.offTitle}
        actions={
          <Link to="/login" className={buttonVariants({ variant: "outline" })}>
            {texts().common.backToSignIn}
          </Link>
        }
      >
        {t.offBody}
      </AuthState>
    );
  }

  return <RecoveryForm />;
}

function RecoveryForm() {
  const t = texts().forgotPassword;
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
      return result.error ? t.failed : null;
    });
    setPending(false);
    setError(problem);
    setRequested(problem === null);
  }

  if (requested) {
    return (
      <AuthCard title={t.requestedTitle} description={t.requestedDescription}>
        <div className="flex flex-col gap-4">
          <Alert>
            <MailCheck />
            <AlertDescription>{t.requestedBody}</AlertDescription>
          </Alert>
          <BackToSignIn />
        </div>
      </AuthCard>
    );
  }

  return (
    <AuthCard title={t.title} description={t.description}>
      <form method="post" onSubmit={handleSubmit} className="flex flex-col gap-4">
        {error && (
          <Alert variant="destructive">
            <TriangleAlert />
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}
        <Field>
          <FieldLabel htmlFor="email">{texts().common.email}</FieldLabel>
          <Input id="email" name="email" type="email" autoComplete="email" required />
        </Field>
        <Button type="submit" disabled={pending}>
          {pending ? t.submitting : t.submit}
        </Button>
        <BackToSignIn />
      </form>
    </AuthCard>
  );
}

function BackToSignIn() {
  return (
    <Link to="/login" className="text-sm text-muted-foreground underline-offset-4 hover:underline">
      {texts().common.backToSignIn}
    </Link>
  );
}
