import { createFileRoute, Link } from "@tanstack/react-router";
import { KeyRound, TriangleAlert } from "lucide-react";
import { type SubmitEvent, useState } from "react";
import { z } from "zod";
import { AuthCard } from "@/components/auth-card";
import { PasswordField } from "@/components/password-field";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { texts } from "@/i18n/texts";
import { requireSignedIn } from "@/server/auth";
import { openPageAfterSignIn } from "@/lib/after-sign-in";
import { authClient } from "@/lib/auth-client";
import { authErrorMessage } from "@/lib/auth-error";
import { problemOf } from "@/lib/form-request";
import { changePasswordSchema, type PasswordFieldErrors } from "@/lib/password";
import { searchParam } from "@/lib/search";
import { pageTitle } from "@/lib/site";

const searchSchema = z.object({ redirect: searchParam(z.string()) });

// This page is outside `_authed/` on purpose: a user who still has an initial password is sent
// here by every other signed-in page, so it must accept that user.
export const Route = createFileRoute("/change-password")({
  validateSearch: searchSchema,
  beforeLoad: async ({ location }) => {
    const session = await requireSignedIn(location.href);
    return { session };
  },
  head: () => ({ meta: [{ title: pageTitle(texts().changePassword.title) }] }),
  component: ChangePasswordPage,
});

function ChangePasswordPage() {
  const search = Route.useSearch();
  const { session } = Route.useRouteContext();
  const t = texts().changePassword;
  const { passwordForm } = texts();
  const [fieldErrors, setFieldErrors] = useState<PasswordFieldErrors>({});
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function handleSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const input = Object.fromEntries(new FormData(event.currentTarget));
    const parsed = changePasswordSchema.safeParse(input);

    if (!parsed.success) {
      setFieldErrors(z.flattenError(parsed.error).fieldErrors);
      return;
    }

    setFieldErrors({});
    setError(null);
    setPending(true);
    const { currentPassword, newPassword } = parsed.data;
    const problem = await problemOf(async () => {
      const result = await authClient.changePassword({
        currentPassword,
        newPassword,
        revokeOtherSessions: true,
      });

      if (result.error) {
        return authErrorMessage(result.error, passwordForm.failed);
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
    <AuthCard title={t.title} description={t.signedInAs(session.user.email)}>
      <form method="post" onSubmit={handleSubmit} className="flex flex-col gap-4" noValidate>
        {session.user.mustChangePassword && (
          <Alert variant="warning">
            <KeyRound />
            <AlertTitle>{t.temporaryTitle}</AlertTitle>
            <AlertDescription>{t.temporaryBody}</AlertDescription>
          </Alert>
        )}
        {error && (
          <Alert variant="destructive">
            <TriangleAlert />
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}
        <PasswordField
          name="currentPassword"
          label={passwordForm.current}
          autoComplete="current-password"
          errors={fieldErrors.currentPassword}
        />
        <PasswordField
          name="newPassword"
          label={passwordForm.new}
          autoComplete="new-password"
          errors={fieldErrors.newPassword}
        />
        <PasswordField
          name="confirmPassword"
          label={passwordForm.repeat}
          autoComplete="new-password"
          errors={fieldErrors.confirmPassword}
        />
        <Button type="submit" disabled={pending}>
          {pending ? t.submitting : t.submit}
        </Button>
        {!session.user.mustChangePassword && (
          <Link
            to="/account"
            className="text-sm text-muted-foreground underline-offset-4 hover:underline"
          >
            {texts().common.backToAccount}
          </Link>
        )}
      </form>
    </AuthCard>
  );
}
