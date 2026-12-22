import { type SubmitEvent, useId, useState } from "react";
import { Button } from "@/components/ui/button";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { displayNameSchema } from "@/lib/account";
import { authClient } from "@/lib/auth-client";

type Status = { kind: "idle" } | { kind: "saved" } | { kind: "error"; message: string };

interface NameFormProps {
  name: string;
  onSaved: () => Promise<void>;
}

/** The name belongs to the auth server, so this form saves it there and not in the app. */
export function NameForm({ name, onSaved }: NameFormProps) {
  const nameId = useId();
  const [status, setStatus] = useState<Status>({ kind: "idle" });
  const [pending, setPending] = useState(false);

  async function handleSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const parsed = displayNameSchema.safeParse(form.get("name"));

    if (!parsed.success) {
      setStatus({ kind: "error", message: parsed.error.issues[0]?.message ?? "Enter your name." });
      return;
    }

    setPending(true);
    const result = await authClient.updateUser({ name: parsed.data });

    if (result.error) {
      setStatus({ kind: "error", message: result.error.message ?? "The name was not saved." });
      setPending(false);
      return;
    }

    await onSaved();
    setStatus({ kind: "saved" });
    setPending(false);
  }

  return (
    <form onSubmit={handleSubmit} noValidate>
      <Field data-invalid={status.kind === "error" ? true : undefined}>
        <FieldLabel htmlFor={nameId}>Name</FieldLabel>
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
            {pending ? "Saving…" : "Save name"}
          </Button>
        </div>
        <p id={`${nameId}-status`} role="status" className="min-h-5 text-sm">
          {status.kind === "error" && (
            <span className="text-destructive fade-in-0 duration-200 motion-safe:animate-in">
              {status.message}
            </span>
          )}
          {status.kind === "saved" && (
            <span className="text-emerald-700 fade-in-0 duration-200 motion-safe:animate-in">
              Name saved.
            </span>
          )}
        </p>
      </Field>
    </form>
  );
}
