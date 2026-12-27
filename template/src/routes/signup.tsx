import { createFileRoute, Link } from "@tanstack/react-router";
import { Lock, MailCheck, TriangleAlert } from "lucide-react";
import { type SubmitEvent, useState } from "react";
import { z } from "zod";
import { AuthCard } from "@/components/auth-card";
import { AuthState } from "@/components/auth-state";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button, buttonVariants } from "@/components/ui/button";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { texts } from "@/i18n/texts";
import { displayNameSchema } from "@/lib/account";
import { openPageAfterSignIn } from "@/lib/after-sign-in";
import { authClient } from "@/lib/auth-client";
import { authErrorMessage } from "@/lib/auth-error";
import { problemOf } from "@/lib/form-request";
import { searchParam } from "@/lib/search";
import { pageTitle } from "@/lib/site";
import { redirectSignedIn } from "@/server/auth";
import { getAuthSettings } from "@/server/auth-settings";

const searchSchema = z.object({ redirect: searchParam(z.string()) });

export const Route = createFileRoute("/signup")({
  validateSearch: searchSchema,
  beforeLoad: ({ search }) => redirectSignedIn(search.redirect),
  loader: () => getAuthSettings(),
  head: () => ({ meta: [{ title: pageTitle(texts().signup.title) }] }),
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
  const t = texts().signup;

  return (
    <AuthState
      icon={Lock}
      title={t.closedTitle}
      actions={
        <Link to="/login" className={buttonVariants({ variant: "outline" })}>
          {texts().common.signIn}
        </Link>
      }
    >
      {t.closedBody}
    </AuthState>
  );
}

function SignupForm({ requested }: { requested: string | undefined }) {
  const t = texts().signup;
  const { common } = texts();
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [awaitingVerification, setAwaitingVerification] = useState(false);

  async function handleSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const name = displayNameSchema.safeParse(form.get("name"));
    const email = String(form.get("email"));
    const password = String(form.get("password"));

    if (!name.success) {
      setError(name.error.issues[0]?.message ?? texts().nameForm.enterName);
      return;
    }

    setPending(true);
    setError(null);
    const problem = await problemOf(async () => {
      const result = await authClient.signUp.email({ name: name.data, email, password });

      if (result.error) {
        return authErrorMessage(result.error, t.failed);
      }

      // Without a token there is no session yet, and the rest happens by email. The auth server
      // gives the same answer when the address already has an account.
      if (!result.data.token) {
        setAwaitingVerification(true);
        return null;
      }

      await openPageAfterSignIn(requested);
      return null;
    });

    if (problem !== null) {
      setError(problem);
      setPending(false);
    }
  }

  if (awaitingVerification) {
    return (
      <AuthCard title={t.checkEmailTitle} description={t.checkEmailDescription}>
        <Alert>
          <MailCheck />
          <AlertDescription>
            {t.checkEmailBody((words) => (
              <Link to="/login" search={{ redirect: requested }}>
                {words}
              </Link>
            ))}
          </AlertDescription>
        </Alert>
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
          <FieldLabel htmlFor="name">{common.name}</FieldLabel>
          <Input id="name" name="name" autoComplete="name" required />
        </Field>
        <Field>
          <FieldLabel htmlFor="email">{common.email}</FieldLabel>
          <Input id="email" name="email" type="email" autoComplete="email" required />
        </Field>
        <Field>
          <FieldLabel htmlFor="password">{common.password}</FieldLabel>
          <Input
            id="password"
            name="password"
            type="password"
            autoComplete="new-password"
            minLength={8}
            required
          />
        </Field>
        <Button type="submit" disabled={pending}>
          {pending ? t.submitting : t.submit}
        </Button>
        <p className="text-sm text-muted-foreground">
          {t.alreadyRegistered}{" "}
          <Link
            to="/login"
            search={{ redirect: requested }}
            className="underline-offset-4 hover:underline"
          >
            {common.signIn}
          </Link>
        </p>
      </form>
    </AuthCard>
  );
}
