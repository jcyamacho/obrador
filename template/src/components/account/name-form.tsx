import { type SubmitEvent, useId, useState } from "react";
import { Button } from "@/components/ui/button";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { texts } from "@/i18n/texts";
import { displayNameSchema } from "@/lib/account";
import { authClient } from "@/lib/auth-client";
import { authErrorMessage } from "@/lib/auth-error";
import { problemOf } from "@/lib/form-request";

type Status = { kind: "idle" } | { kind: "saved" } | { kind: "error"; message: string };

interface NameFormProps {
  name: string;
  onSaved: () => Promise<void>;
}

/** The name belongs to the auth server, so this form saves it there and not in the app. */
export function NameForm({ name, onSaved }: NameFormProps) {
  const t = texts().nameForm;
  const nameId = useId();
  const [status, setStatus] = useState<Status>({ kind: "idle" });
  const [pending, setPending] = useState(false);

  async function handleSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const parsed = displayNameSchema.safeParse(form.get("name"));

    if (!parsed.success) {
      setStatus({ kind: "error", message: parsed.error.issues[0]?.message ?? t.enterName });
      return;
    }

    setPending(true);
    const problem = await problemOf(async () => {
      const result = await authClient.updateUser({ name: parsed.data });

      if (result.error) {
        return authErrorMessage(result.error, t.failed);
      }

      await onSaved();
      return null;
    });
    setStatus(problem === null ? { kind: "saved" } : { kind: "error", message: problem });
    setPending(false);
  }

  return (
    <form method="post" onSubmit={handleSubmit} noValidate>
      <Field data-invalid={status.kind === "error" ? true : undefined}>
        <FieldLabel htmlFor={nameId}>{texts().common.name}</FieldLabel>
        <div className="flex gap-2">
          <Input
            id={nameId}
            name="name"
            defaultValue={name}
            autoComplete="name"
            aria-invalid={status.kind === "error" ? true : undefined}
            aria-describedby={`${nameId}-status`}
          />
          <Button type="submit" variant="outline" disabled={pending}>
            {pending ? t.submitting : t.submit}
          </Button>
        </div>
        <p id={`${nameId}-status`} role="status" className="min-h-5 text-sm">
          {status.kind === "error" && (
            <span className="text-destructive fade-in-0 duration-200 motion-safe:animate-in">
              {status.message}
            </span>
          )}
          {status.kind === "saved" && (
            <span className="text-success fade-in-0 duration-200 motion-safe:animate-in">
              {t.saved}
            </span>
          )}
        </p>
      </Field>
    </form>
  );
}
