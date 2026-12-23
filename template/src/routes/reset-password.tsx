import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { LinkIcon, TriangleAlert } from "lucide-react";
import { type SubmitEvent, useState } from "react";
import { z } from "zod";
import { AuthCard } from "@/components/auth-card";
import { AuthState } from "@/components/auth-state";
import { PasswordField } from "@/components/password-field";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button, buttonVariants } from "@/components/ui/button";
import { authClient } from "@/lib/auth-client";
import { authErrorMessage } from "@/lib/auth-error";
import { problemOf } from "@/lib/form-request";
import {
  isExpiredTokenError,
  type PasswordFieldErrors,
  readResetLink,
  resetPasswordSchema,
} from "@/lib/password";
import { searchParam } from "@/lib/search";
import { pageTitle } from "@/lib/site";

const searchSchema = z.object({
  token: searchParam(z.string()),
  error: searchParam(z.string()),
});

export const Route = createFileRoute("/reset-password")({
  validateSearch: searchSchema,
  head: () => ({ meta: [{ title: pageTitle("Choose a new password") }] }),
  component: ResetPasswordPage,
});

function ResetPasswordPage() {
  const link = readResetLink(Route.useSearch());
  const [expired, setExpired] = useState(false);

  if (link.state === "expired" || expired) {
    return (
      <AuthState
        icon={LinkIcon}
        title="This link no longer works"
        actions={
          <>
            <Link to="/forgot-password" className={buttonVariants()}>
              Request a new link
            </Link>
            <Link to="/login" className={buttonVariants({ variant: "outline" })}>
              Sign in
            </Link>
          </>
        }
      >
        Reset links expire and work only once. Request a new one to choose a password.
      </AuthState>
    );
  }

  return <ResetForm token={link.token} onExpired={() => setExpired(true)} />;
}

function ResetForm({ token, onExpired }: { token: string; onExpired: () => void }) {
  const navigate = useNavigate();
  const [fieldErrors, setFieldErrors] = useState<PasswordFieldErrors>({});
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function handleSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const input = Object.fromEntries(new FormData(event.currentTarget));
    const parsed = resetPasswordSchema.safeParse(input);

    if (!parsed.success) {
      setFieldErrors(z.flattenError(parsed.error).fieldErrors);
      return;
    }

    setFieldErrors({});
    setError(null);
    setPending(true);
    const { newPassword } = parsed.data;
    const problem = await problemOf(async () => {
      const result = await authClient.resetPassword({ newPassword, token });

      if (isExpiredTokenError(result.error)) {
        onExpired();
        return null;
      }

      if (result.error) {
        return authErrorMessage(result.error, "The password was not changed. Try again.");
      }

      await navigate({ to: "/login", search: { passwordReset: true } });
      return null;
    });

    if (problem !== null) {
      setError(problem);
      setPending(false);
    }
  }

  return (
    <AuthCard title="Choose a new password" description="Then sign in with it.">
      <form onSubmit={handleSubmit} className="flex flex-col gap-4" noValidate>
        {error && (
          <Alert variant="destructive">
            <TriangleAlert />
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}
        <PasswordField
          name="newPassword"
          label="New password"
          autoComplete="new-password"
          errors={fieldErrors.newPassword}
        />
        <PasswordField
          name="confirmPassword"
          label="New password, again"
          autoComplete="new-password"
          errors={fieldErrors.confirmPassword}
        />
        <Button type="submit" disabled={pending}>
          {pending ? "Saving…" : "Save new password"}
        </Button>
      </form>
    </AuthCard>
  );
}
