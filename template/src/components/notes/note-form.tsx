import { type SubmitEvent, useId, useState } from "react";
import { z } from "zod";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { type NoteInput, noteInputSchema } from "@/lib/notes";

type FieldErrors = Partial<Record<keyof NoteInput, string[]>>;

interface NoteFormProps {
  initial?: NoteInput;
  submitLabel: string;
  onSubmit: (input: NoteInput) => Promise<void>;
  onCancel?: () => void;
}

/** Creates or edits a note. It validates in the browser and reports the result to `onSubmit`. */
export function NoteForm({ initial, submitLabel, onSubmit, onCancel }: NoteFormProps) {
  const titleId = useId();
  const bodyId = useId();
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [failed, setFailed] = useState(false);
  const [pending, setPending] = useState(false);

  async function handleSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const values = Object.fromEntries(new FormData(form));
    const parsed = noteInputSchema.safeParse(values);

    if (!parsed.success) {
      setFieldErrors(z.flattenError(parsed.error).fieldErrors);
      return;
    }

    setFieldErrors({});
    setFailed(false);
    setPending(true);

    try {
      await onSubmit(parsed.data);
      form.reset();
    } catch {
      setFailed(true);
    } finally {
      setPending(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-4" noValidate>
      <div className="flex flex-col gap-2">
        <Label htmlFor={titleId}>Title</Label>
        <Input
          id={titleId}
          name="title"
          defaultValue={initial?.title}
          aria-invalid={fieldErrors.title ? true : undefined}
          aria-describedby={fieldErrors.title ? `${titleId}-error` : undefined}
        />
        {fieldErrors.title && (
          <p id={`${titleId}-error`} className="text-sm text-destructive">
            {fieldErrors.title[0]}
          </p>
        )}
      </div>
      <div className="flex flex-col gap-2">
        <Label htmlFor={bodyId}>Note</Label>
        <Textarea
          id={bodyId}
          name="body"
          rows={3}
          defaultValue={initial?.body}
          aria-invalid={fieldErrors.body ? true : undefined}
          aria-describedby={fieldErrors.body ? `${bodyId}-error` : undefined}
        />
        {fieldErrors.body && (
          <p id={`${bodyId}-error`} className="text-sm text-destructive">
            {fieldErrors.body[0]}
          </p>
        )}
      </div>
      {failed && (
        <p role="alert" className="text-sm text-destructive">
          The note could not be saved. Try again.
        </p>
      )}
      <div className="flex gap-2">
        <Button type="submit" disabled={pending}>
          {pending ? "Saving…" : submitLabel}
        </Button>
        {onCancel && (
          <Button type="button" variant="ghost" onClick={onCancel} disabled={pending}>
            Cancel
          </Button>
        )}
      </div>
    </form>
  );
}
